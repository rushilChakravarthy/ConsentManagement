import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Row, Sql } from './db.ts'
import { body, type Body, type Ctx, currentNotice, factsOf, LIMITS, MIN, readSession, send, shape } from './context.ts'
import { randomToken, sha256 } from './crypto.ts'
import { needsAnswer, type NoticeContent, stateOf, widening } from './domain.ts'
import { ApiError, conflict, invalid, notFound } from './errors.ts'
import { append } from './ledger.ts'
import { consentRow, describeConsent, OWNED_SELECT, saveConsent, withdrawConsent } from './consents.ts'
import { verifyPassword } from './routes-auth.ts'

export function personRoutes(app: FastifyInstance, ctx: Ctx) {
  const person = async (req: FastifyRequest) => {
    const s = await readSession(ctx, req)
    if (!s.personId) throw new ApiError(403, 'person_only', 'Sign in with your personal account to do this.')
    return { ...s, personId: s.personId }
  }
  const recent = (s: { reauthAt: Date | null }) => {
    if (!s.reauthAt || +ctx.now() - +s.reauthAt > LIMITS.reauthMinutes * MIN)
      throw new ApiError(403, 'confirm_password', 'Enter your password again to continue.')
  }

  app.get('/me', async (req) => {
    const s = await person(req)
    return (await ctx.db.query('SELECT name, email FROM people WHERE id = $1', [s.personId])).rows[0]
  })
  app.post<{ Body: Body }>('/me/confirm-password', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: body({ password: shape.text(200) }) }, async (req, reply) => {
    const s = await person(req)
    await verifyPassword(ctx, 'people', (await ctx.db.query('SELECT * FROM people WHERE id = $1', [s.personId])).rows[0], req.body.password)
    await ctx.db.query('UPDATE sessions SET reauth_at = $2 WHERE id = $1', [s.id, ctx.now()])
    return send(reply, 204)
  })
  app.get('/me/sessions', async (req) => {
    const s = await person(req)
    const { rows } = await ctx.db.query('SELECT id, device, created_at, last_seen FROM sessions WHERE person_id = $1 AND expires_at > $2 ORDER BY last_seen DESC', [s.personId, ctx.now()])
    return rows.map((r) => ({ id: r.id, device: r.device, signedInAt: r.created_at, lastSeen: r.last_seen, thisPhone: r.id === s.id }))
  })
  app.delete<{ Params: { id: string } }>('/me/sessions/:id', { schema: { params: ID } }, async (req, reply) => {
    const s = await person(req)
    const { rows } = await ctx.db.query('DELETE FROM sessions WHERE id = $1 AND person_id = $2 RETURNING id', [req.params.id, s.personId])
    if (!rows.length) throw notFound('phone')
    return send(reply, 204)
  })

  // ---- Answering a request ----

  /** Opening ties the request to one person, so nobody else can answer it. */
  app.post<{ Params: { id: string } }>('/me/requests/:id/open', async (req) => {
    const s = await person(req)
    return ctx.db.tx(async (sql) => {
      const r = await openRequest(sql, req.params.id, s.personId)
      const { notice, items } = await questions(sql, r, s.personId)
      if (!items.some((i) => i.ask)) return { answered: true, returnUrl: await finish(sql, r, s.personId) }
      return {
        answered: false, id: r.id, expiresAt: r.expires_at, app: { id: r.app_id, name: r.app_name, organization: r.org_name },
        noticeVersion: notice.version, languages: notice.content.languages, title: notice.content.title, body: notice.content.body,
        purposes: items.filter((i) => i.ask).map((i) => ({ ...i.purpose, changes: i.changes })),
        renewal: items.some((i) => i.ask && i.changes.length > 0),
      }
    })
  })

  app.post<{ Params: { id: string }; Body: Body }>('/me/requests/:id/answer', {
    schema: body({ noticeVersion: shape.int(1, 1e6), language: shape.text(5, 2), choices: { type: 'object', additionalProperties: shape.bool, maxProperties: 20 } }),
  }, async (req) => {
    const s = await person(req), b = req.body
    const returnUrl = await ctx.db.tx(async (sql) => {
      const r = await openRequest(sql, req.params.id, s.personId)
      const { notice, items } = await questions(sql, r, s.personId)
      if (notice.version !== b.noticeVersion) throw conflict('notice_changed', 'The notice was just updated. Please read the new one.')
      if (!notice.content.languages.includes(b.language)) throw invalid('That language is not part of this notice.')
      const asked = items.filter((i) => i.ask)
      const codes = Object.keys(b.choices)
      if (codes.length !== asked.length || !asked.every((i) => typeof b.choices[i.purpose.code] === 'boolean'))
        throw invalid('Send one choice for each purpose that was asked.', 'choices_incomplete')
      const subjectId = await subjectFor(sql, r.app_id, s.personId)
      for (const { purpose } of asked)
        await saveConsent(ctx, sql, { orgId: r.org_id, appId: r.app_id, subjectId, purpose, notice, language: b.language, state: b.choices[purpose.code] ? 'granted' : 'declined' })
      return finish(sql, r, s.personId)
    })
    ctx.kickAlerts()
    return { returnUrl }
  })

  app.post<{ Params: { id: string } }>('/me/requests/:id/leave', async (req) => {
    const s = await person(req)
    return ctx.db.tx(async (sql) => {
      const r = await openRequest(sql, req.params.id, s.personId)
      await sql.query(`UPDATE consent_requests SET status = 'no_choice', finished_at = $2 WHERE id = $1`, [r.id, ctx.now()])
      return { returnUrl: returnLink(r, { status: 'no_choice' }) }
    })
  })

  async function openRequest(sql: Sql, id: string, personId: string): Promise<Row> {
    const r = (await sql.query(
      `SELECT r.*, a.name AS app_name, a.return_url, a.status AS app_status, o.id AS org_id, o.name AS org_name
       FROM consent_requests r JOIN apps a ON a.id = r.app_id JOIN orgs o ON o.id = a.org_id WHERE r.id = $1 FOR UPDATE OF r`, [id])).rows[0]
    if (!r || (r.person_id && r.person_id !== personId)) throw notFound('request')
    if (r.status !== 'pending') throw new ApiError(410, 'request_used', 'This request was already answered. Go back to the app to start again.')
    if (r.expires_at <= ctx.now()) throw new ApiError(410, 'request_expired', 'This request has ended. Nothing was allowed. Go back to the app to start again.')
    if (r.app_status !== 'active') throw new ApiError(403, 'app_suspended', 'This app cannot ask for consent right now.')
    if (!r.person_id) await sql.query('UPDATE consent_requests SET person_id = $2 WHERE id = $1', [id, personId])
    return r
  }

  async function questions(sql: Sql, r: Row, personId: string) {
    const notice = (await currentNotice(sql, r.app_id))! as Row & { content: NoticeContent }
    const subject = (await sql.query('SELECT id FROM subjects WHERE app_id = $1 AND person_id = $2', [r.app_id, personId])).rows[0]
    const retired = (await sql.query('SELECT id FROM purposes WHERE org_id = $1 AND retired_at IS NOT NULL', [r.org_id])).rows.map((x) => x.id)
    const items = []
    for (const purpose of notice.content.purposes.filter((p) => r.purpose_codes.includes(p.code) && !retired.includes(p.id))) {
      const facts = factsOf(subject && (await consentRow(sql, subject.id, purpose.id)))
      items.push({ purpose, ask: needsAnswer(facts, purpose, ctx.now()), changes: facts ? widening(facts.seen, purpose) : [] })
    }
    return { notice, items }
  }

  /** The one-time code proves to the app's server that this answer came back through its own link. */
  async function finish(sql: Sql, r: Row, personId: string) {
    const code = randomToken(), subjectId = await subjectFor(sql, r.app_id, personId)
    await sql.query(`UPDATE consent_requests SET status = 'completed', subject_id = $2, code_hash = $3, finished_at = $4 WHERE id = $1`, [r.id, subjectId, sha256(code), ctx.now()])
    return returnLink(r, { status: 'completed', code })
  }

  // ---- My permissions ----

  app.get('/me/permissions', async (req) => {
    const s = await person(req)
    const rows = (await ctx.db.query(`${OWNED_SELECT} WHERE s.person_id = $1 ORDER BY o.name, a.name, p.code`, [s.personId])).rows
    return Promise.all(rows.map((r) => describeConsent(ctx, ctx.db, r)))
  })
  app.get<{ Params: { id: string } }>('/me/permissions/:id', { schema: { params: ID } }, async (req) => {
    const s = await person(req)
    const row = await mine(ctx.db, s.personId, req.params.id)
    const latest = (await currentNotice(ctx.db, row.app_id))!
    const purpose = (latest.content as NoticeContent).purposes.find((p) => p.id === row.purpose_id)
    const show = (n: NoticeContent, version: number) => ({ version, languages: n.languages, title: n.title, body: n.body })
    return {
      ...(await describeConsent(ctx, ctx.db, row)), seenNotice: show(row.seen_content, row.seen_version),
      current: purpose ? { ...show(latest.content, latest.version), purpose, changes: widening(factsOf(row)!.seen, purpose) } : null,
    }
  })
  const mine = async (sql: Sql, personId: string, id: string) => {
    const row = (await sql.query(`${OWNED_SELECT} WHERE s.person_id = $1 AND c.id = $2`, [personId, id])).rows[0]
    if (!row) throw notFound('permission')
    return row
  }

  app.post<{ Params: { id: string } }>('/me/permissions/:id/withdraw', { schema: { params: ID } }, async (req) => {
    const s = await person(req)
    const out = await ctx.db.tx(async (sql) => {
      await withdrawConsent(ctx, sql, (await mine(sql, s.personId, req.params.id)) as any)
      return describeConsent(ctx, sql, await mine(sql, s.personId, req.params.id))
    })
    ctx.kickAlerts()
    return out
  })

  app.post<{ Params: { id: string }; Body: Body }>('/me/permissions/:id/grant', { schema: { params: ID, ...body({ noticeVersion: shape.int(1, 1e6), language: shape.text(5, 2) }) } }, async (req) => {
    const s = await person(req)
    const out = await ctx.db.tx(async (sql) => {
      const row = await mine(sql, s.personId, req.params.id)
      const notice = (await currentNotice(sql, row.app_id))!
      if (notice.version !== req.body.noticeVersion) throw conflict('notice_changed', 'The notice was just updated. Please read the new one.')
      if (!notice.content.languages.includes(req.body.language)) throw invalid('That language is not part of this notice.')
      const purpose = (notice.content as NoticeContent).purposes.find((p) => p.id === row.purpose_id)
      if (!purpose || row.retired_at || row.app_status !== 'active') throw conflict('not_offered', 'This app no longer asks for this permission.')
      if (stateOf(factsOf(row), purpose, ctx.now()) !== 'granted')
        await saveConsent(ctx, sql, { orgId: row.org_id, appId: row.app_id, subjectId: row.subject_id, purpose, notice, language: req.body.language, state: 'granted' })
      return describeConsent(ctx, sql, await mine(sql, s.personId, req.params.id))
    })
    ctx.kickAlerts()
    return out
  })

  app.post<{ Params: { id: string } }>('/me/apps/:id/withdraw-all', { schema: { params: ID } }, async (req) => {
    const s = await person(req)
    const withdrawn = await ctx.db.tx(async (sql) => {
      const rows = (await sql.query(`${OWNED_SELECT} WHERE s.person_id = $1 AND a.id = $2 ORDER BY c.id`, [s.personId, req.params.id])).rows
      let n = 0
      for (const r of rows) if (await withdrawConsent(ctx, sql, r as any)) n++
      return n
    })
    ctx.kickAlerts()
    return { withdrawn }
  })

  const history = async (personId: string) => (await ctx.db.query(
    `SELECT l.at, l.type, l.payload, a.name AS app, o.name AS organization, n.content AS notice FROM ledger l
     JOIN subjects s ON s.id = l.subject JOIN apps a ON a.id = s.app_id JOIN orgs o ON o.id = a.org_id
     JOIN notice_versions n ON n.app_id = a.id AND n.version = (l.payload->>'noticeVersion')::int
     WHERE s.person_id = $1 AND l.type LIKE 'consent.%' ORDER BY l.at DESC, l.seq DESC`, [personId])).rows.map((r) => ({
    at: r.at, decision: r.type.slice('consent.'.length), app: r.app, organization: r.organization, purpose: r.payload.purpose,
    purposeTitle: (r.notice as NoticeContent).purposes.find((p) => p.code === r.payload.purpose)?.title ?? {},
    dataTypes: r.payload.dataTypes, noticeVersion: r.payload.noticeVersion, language: r.payload.language, expiresAt: r.payload.expiresAt,
  }))
  app.get('/me/history', async (req) => history((await person(req)).personId))
  app.get<{ Querystring: { format?: string } }>('/me/export', { schema: { querystring: { type: 'object', properties: { format: { enum: ['json', 'csv'] } } } } }, async (req, reply) => {
    const s = await person(req)
    recent(s)
    const rows = await history(s.personId)
    if (req.query.format !== 'csv') return { exportedAt: ctx.now(), decisions: rows }
    const cols = ['at', 'decision', 'app', 'organization', 'purpose', 'dataTypes', 'noticeVersion', 'language', 'expiresAt'] as const
    // A leading = + - @ would run as a formula in a spreadsheet, so it is quoted as text.
    const cell = (v: unknown) => `"${String(Array.isArray(v) ? v.join('; ') : v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`
    return reply.type('text/csv; charset=utf-8').send([cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n'))
  })

  app.delete('/me', async (req, reply) => {
    const s = await person(req)
    recent(s)
    await ctx.db.tx(async (sql) => {
      const rows = (await sql.query(`${OWNED_SELECT} WHERE s.person_id = $1 ORDER BY o.id, c.id`, [s.personId])).rows
      for (const r of rows) await withdrawConsent(ctx, sql, r as any)
      const subjects = (await sql.query('SELECT s.id, a.org_id FROM subjects s JOIN apps a ON a.id = s.app_id WHERE s.person_id = $1 ORDER BY a.org_id', [s.personId])).rows
      for (const x of subjects) await append(sql, x.org_id, ctx.now(), { type: 'account.erased', actor: 'person', subject: x.id, payload: {} })
      await sql.query('DELETE FROM people WHERE id = $1', [s.personId]) // sessions and resets go too; subjects lose their link
    })
    ctx.kickAlerts()
    return send(reply, 204)
  })
}

export const ID = { type: 'object', properties: { id: shape.uuid } }

async function subjectFor(sql: Sql, appId: string, personId: string): Promise<string> {
  await sql.query('INSERT INTO subjects (id, app_id, person_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [`sub_${randomToken(18)}`, appId, personId])
  return (await sql.query('SELECT id FROM subjects WHERE app_id = $1 AND person_id = $2', [appId, personId])).rows[0]!.id
}

export function returnLink(r: Row, params: Record<string, string>) {
  const u = new URL(r.return_url)
  for (const [k, v] of Object.entries({ request_id: r.id, state: r.state, ...params })) u.searchParams.set(k, v)
  return u.toString()
}
