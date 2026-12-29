import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Row, Sql } from './db.ts'
import { body, type Body, type Ctx, currentNotice, factsOf, HOUR, LIMITS, plus, readSession, send, shape } from './context.ts'
import { canonical, hashPassword, randomToken, sha256 } from './crypto.ts'
import { CHECKLIST, LANGUAGES, type NoticeContent, noticeWidening, publishProblems, stateOf } from './domain.ts'
import { ApiError, conflict, invalid, notFound } from './errors.ts'
import { append } from './ledger.ts'
import { ID } from './routes-person.ts'

const params = { params: ID }
const purposeFields = {
  name: shape.text(80), dataTypes: shape.list(shape.code, 20), recipients: shape.list(shape.text(80), 20, 0),
  retentionDays: shape.int(1, 3650), consentDays: shape.int(1, 1825),
}
const words = { type: 'object', additionalProperties: { type: 'string', maxLength: 4000 }, maxProperties: LANGUAGES.length }

export function orgRoutes(app: FastifyInstance, ctx: Ctx) {
  const member = async (req: FastifyRequest, role?: 'admin') => {
    const s = await readSession(ctx, req)
    if (!s.orgId) throw new ApiError(403, 'organization_only', 'Sign in with an organization account to do this.')
    if (role && s.role !== role) throw new ApiError(403, 'admin_only', 'Only an administrator can do this.')
    return { ...s, orgId: s.orgId }
  }
  const admin = (req: FastifyRequest) => member(req, 'admin')
  // Every lookup names the organization. A record of another one looks exactly like a missing one.
  const ownApp = async (sql: Sql, orgId: string, id: string): Promise<Row> => {
    const r = (await sql.query('SELECT * FROM apps WHERE id = $1 AND org_id = $2', [id, orgId])).rows[0]
    if (!r) throw notFound('app')
    return r
  }
  const log = (sql: Sql, orgId: string, type: string, payload: Record<string, unknown>) => append(sql, orgId, ctx.now(), { type, actor: 'admin', payload })
  const checkUrl = (value: string, what: string) => {
    let u: URL
    try { u = new URL(value) } catch { throw invalid(`The ${what} is not a valid address.`, 'invalid_url') }
    if (u.hash || u.username || u.password) throw invalid(`The ${what} cannot contain a # part or a password.`, 'invalid_url')
    if (u.protocol !== 'https:' && !(ctx.config.allowInsecureUrls && u.protocol === 'http:')) throw invalid(`The ${what} must start with https://.`, 'invalid_url')
    return u.toString()
  }

  app.get('/org', async (req) => {
    const s = await member(req)
    const org = (await ctx.db.query('SELECT o.name, m.email FROM orgs o JOIN members m ON m.org_id = o.id WHERE m.id = $1', [s.memberId])).rows[0]!
    return { ...org, role: s.role, languages: LANGUAGES, checklist: CHECKLIST }
  })
  app.get('/org/members', async (req) => {
    const s = await admin(req)
    return (await ctx.db.query('SELECT id, email, role FROM members WHERE org_id = $1 ORDER BY created_at', [s.orgId])).rows
  })
  app.post<{ Body: Body }>('/org/members', { schema: body({ email: shape.email, password: shape.password, role: { enum: ['admin', 'auditor'] } }) }, async (req, reply) => {
    const s = await admin(req), id = crypto.randomUUID(), hash = await hashPassword(req.body.password)
    await ctx.db.tx(async (sql) => {
      const { rows } = await sql.query('INSERT INTO members (id, org_id, email, password_hash, role, created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id',
        [id, s.orgId, req.body.email.trim().toLowerCase(), hash, req.body.role, ctx.now()])
      if (!rows.length) throw conflict('email_taken', 'This email already has an account.')
      await log(sql, s.orgId, 'member.added', { member: id, role: req.body.role })
    })
    return send(reply, 201, { id })
  })

  // ---- Applications and credentials ----

  const appView = (r: Row) => ({ id: r.id, name: r.name, returnUrl: r.return_url, alertUrl: r.webhook_url, status: r.status })
  app.get('/org/apps', async (req) => {
    const s = await member(req)
    return (await ctx.db.query('SELECT * FROM apps WHERE org_id = $1 ORDER BY name', [s.orgId])).rows.map(appView)
  })
  app.post<{ Body: Body }>('/org/apps', { schema: body({ name: shape.text(80), returnUrl: shape.text(500) }, { alertUrl: shape.text(500) }) }, async (req, reply) => {
    const s = await admin(req), b = req.body, id = crypto.randomUUID()
    const row = await ctx.db.tx(async (sql) => {
      const { rows } = await sql.query('INSERT INTO apps (id, org_id, name, return_url, webhook_url, created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING *',
        [id, s.orgId, b.name.trim(), checkUrl(b.returnUrl, 'return link'), b.alertUrl ? checkUrl(b.alertUrl, 'alert address') : null, ctx.now()])
      if (!rows.length) throw conflict('app_taken', 'You already have an app with this name.')
      await log(sql, s.orgId, 'app.created', { app: id })
      return rows[0]!
    })
    return send(reply, 201, appView(row))
  })
  app.get<{ Params: { id: string } }>('/org/apps/:id', { schema: params }, async (req) => {
    const s = await member(req), a = await ownApp(ctx.db, s.orgId, req.params.id), now = ctx.now()
    const creds = (await ctx.db.query('SELECT * FROM credentials WHERE app_id = $1 ORDER BY created_at DESC', [a.id])).rows
    const latest = await currentNotice(ctx.db, a.id)
    return {
      ...appView(a), noticeVersion: latest?.version ?? null,
      credentials: creds.map((c) => ({
        clientId: c.id, createdAt: c.created_at, endsAt: c.expires_at, status: c.revoked_at ? 'revoked' : c.expires_at && c.expires_at <= now ? 'ended' : 'active',
      })),
    }
  })
  for (const [verb, status] of [['suspend', 'suspended'], ['resume', 'active']] as const)
    app.post<{ Params: { id: string } }>(`/org/apps/:id/${verb}`, { schema: params }, async (req) => {
      const s = await admin(req)
      return ctx.db.tx(async (sql) => {
        const a = await ownApp(sql, s.orgId, req.params.id)
        if (a.status !== status) {
          await sql.query('UPDATE apps SET status = $2 WHERE id = $1', [a.id, status])
          await log(sql, s.orgId, `app.${verb === 'resume' ? 'resumed' : 'suspended'}`, { app: a.id })
        }
        return appView({ ...a, status })
      })
    })

  /** Creating a second credential starts an overlap: older ones end after it, so an app never goes offline. */
  app.post<{ Params: { id: string }; Body: Body }>('/org/apps/:id/credentials', { schema: { ...params, ...body({}, { overlapHours: shape.int(0, LIMITS.overlapHours) }) } }, async (req, reply) => {
    const s = await admin(req), clientId = `ck_${randomToken(12)}`, clientSecret = `cks_${randomToken(32)}`, now = ctx.now()
    await ctx.db.tx(async (sql) => {
      const a = await ownApp(sql, s.orgId, req.params.id)
      const ends = plus(now, (req.body.overlapHours ?? LIMITS.overlapHours) * HOUR)
      await sql.query('UPDATE credentials SET expires_at = LEAST(COALESCE(expires_at, $2), $2) WHERE app_id = $1 AND revoked_at IS NULL', [a.id, ends])
      await sql.query('INSERT INTO credentials (id, app_id, secret_hash, created_at) VALUES ($1,$2,$3,$4)', [clientId, a.id, sha256(clientSecret), now])
      await log(sql, s.orgId, 'credential.created', { app: a.id, credential: clientId })
    })
    return send(reply, 201, { clientId, clientSecret })
  })
  app.post<{ Params: { clientId: string } }>('/org/credentials/:clientId/revoke', async (req, reply) => {
    const s = await admin(req)
    await ctx.db.tx(async (sql) => {
      const c = (await sql.query('SELECT c.* FROM credentials c JOIN apps a ON a.id = c.app_id WHERE c.id = $1 AND a.org_id = $2 FOR UPDATE OF c', [req.params.clientId, s.orgId])).rows[0]
      if (!c) throw notFound('credential')
      if (c.revoked_at) return
      await sql.query('UPDATE credentials SET revoked_at = $2 WHERE id = $1', [c.id, ctx.now()])
      await log(sql, s.orgId, 'credential.revoked', { app: c.app_id, credential: c.id })
    })
    return send(reply, 204)
  })

  // ---- Purposes ----

  const purposeView = (r: Row) => ({
    id: r.id, code: r.code, name: r.name, dataTypes: r.data_types, recipients: r.recipients, retentionDays: r.retention_days, consentDays: r.consent_days, retired: !!r.retired_at,
  })
  app.get('/org/purposes', async (req) => {
    const s = await member(req)
    return (await ctx.db.query('SELECT * FROM purposes WHERE org_id = $1 ORDER BY retired_at IS NOT NULL, name', [s.orgId])).rows.map(purposeView)
  })
  app.post<{ Body: Body }>('/org/purposes', { schema: body({ code: shape.code, ...purposeFields }) }, async (req, reply) => {
    const s = await admin(req), b = req.body, id = crypto.randomUUID()
    const row = await ctx.db.tx(async (sql) => {
      const { rows } = await sql.query(
        `INSERT INTO purposes (id, org_id, code, name, data_types, recipients, retention_days, consent_days, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING *`,
        [id, s.orgId, b.code, b.name.trim(), b.dataTypes, b.recipients, b.retentionDays, b.consentDays, ctx.now()])
      if (!rows.length) throw conflict('purpose_taken', 'You already have a purpose with this code.')
      await log(sql, s.orgId, 'purpose.created', { purpose: b.code, dataTypes: b.dataTypes, recipients: b.recipients, retentionDays: b.retentionDays })
      return rows[0]!
    })
    return send(reply, 201, purposeView(row))
  })
  /** Edits reach people only through the next published notice, which is compared with the last one. */
  app.put<{ Params: { id: string }; Body: Body }>('/org/purposes/:id', { schema: { ...params, ...body(purposeFields) } }, async (req) => {
    const s = await admin(req), b = req.body
    return ctx.db.tx(async (sql) => {
      const { rows } = await sql.query(
        `UPDATE purposes SET name=$3, data_types=$4, recipients=$5, retention_days=$6, consent_days=$7 WHERE id=$1 AND org_id=$2 AND retired_at IS NULL RETURNING *`,
        [req.params.id, s.orgId, b.name.trim(), b.dataTypes, b.recipients, b.retentionDays, b.consentDays])
      if (!rows.length) throw notFound('purpose')
      await log(sql, s.orgId, 'purpose.changed', { purpose: rows[0]!.code, dataTypes: b.dataTypes, recipients: b.recipients, retentionDays: b.retentionDays })
      return purposeView(rows[0]!)
    })
  })
  app.post<{ Params: { id: string } }>('/org/purposes/:id/retire', { schema: params }, async (req, reply) => {
    const s = await admin(req)
    await ctx.db.tx(async (sql) => {
      const p = (await sql.query('SELECT * FROM purposes WHERE id = $1 AND org_id = $2 FOR UPDATE', [req.params.id, s.orgId])).rows[0]
      if (!p) throw notFound('purpose')
      if (p.retired_at) return
      await sql.query('UPDATE purposes SET retired_at = $2 WHERE id = $1', [p.id, ctx.now()])
      await log(sql, s.orgId, 'purpose.retired', { purpose: p.code })
    })
    return send(reply, 204)
  })

  // ---- Notices ----

  const emptyDraft = { languages: ['en', 'hi'], title: {}, body: {}, purposes: [] as { id: string; title: object; description: object }[] }
  /** Joins the draft's wording with the purposes as they are defined right now. */
  async function build(sql: Sql, orgId: string, draft: typeof emptyDraft): Promise<NoticeContent> {
    const rows = (await sql.query('SELECT * FROM purposes WHERE org_id = $1 AND retired_at IS NULL', [orgId])).rows
    return {
      ...draft, title: draft.title as any, body: draft.body as any,
      purposes: draft.purposes.flatMap((d) => {
        const p = rows.find((r) => r.id === d.id)
        return p ? [{ id: p.id, code: p.code, dataTypes: p.data_types, recipients: p.recipients, retentionDays: p.retention_days, consentDays: p.consent_days, title: d.title as any, description: d.description as any }] : []
      }),
    }
  }
  const noticeView = async (sql: Sql, orgId: string, appId: string) => {
    const d = (await sql.query('SELECT * FROM notice_drafts WHERE app_id = $1', [appId])).rows[0]
    const versions = (await sql.query('SELECT id, version, widened, published_at FROM notice_versions WHERE app_id = $1 ORDER BY version DESC', [appId])).rows
    const latest = await currentNotice(sql, appId), draft = (d?.content ?? emptyDraft) as typeof emptyDraft, checklist = d?.checklist ?? {}
    const built = await build(sql, orgId, draft)
    return {
      draft, checklist, problems: publishProblems(built, checklist), widerUse: noticeWidening(latest?.content, built),
      versions: versions.map((v) => ({ id: v.id, version: v.version, widerUse: v.widened, publishedAt: v.published_at })),
    }
  }
  app.get<{ Params: { id: string } }>('/org/apps/:id/notice', { schema: params }, async (req) => {
    const s = await member(req)
    return noticeView(ctx.db, s.orgId, (await ownApp(ctx.db, s.orgId, req.params.id)).id)
  })
  app.put<{ Params: { id: string }; Body: Body }>('/org/apps/:id/notice', {
    schema: {
      ...params, ...body({
        languages: shape.list({ enum: LANGUAGES }, LANGUAGES.length), title: words, body: words,
        purposes: { type: 'array', maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['id', 'title', 'description'], properties: { id: shape.uuid, title: words, description: words } } },
        checklist: { type: 'object', additionalProperties: shape.bool, maxProperties: 10 },
      }),
    },
  }, async (req) => {
    const s = await admin(req), { checklist, ...content } = req.body
    const a = await ownApp(ctx.db, s.orgId, req.params.id)
    await ctx.db.query(`INSERT INTO notice_drafts (app_id, content, checklist, updated_at) VALUES ($1,$2,$3,$4)
      ON CONFLICT (app_id) DO UPDATE SET content = excluded.content, checklist = excluded.checklist, updated_at = excluded.updated_at`,
      [a.id, JSON.stringify(content), JSON.stringify(checklist), ctx.now()])
    return noticeView(ctx.db, s.orgId, a.id)
  })
  app.post<{ Params: { id: string } }>('/org/apps/:id/notice/publish', { schema: params }, async (req, reply) => {
    const s = await admin(req)
    const out = await ctx.db.tx(async (sql) => {
      const a = (await sql.query('SELECT * FROM apps WHERE id = $1 AND org_id = $2 FOR UPDATE', [req.params.id, s.orgId])).rows[0]
      if (!a) throw notFound('app')
      const d = (await sql.query('SELECT * FROM notice_drafts WHERE app_id = $1', [a.id])).rows[0]
      const content = await build(sql, s.orgId, d?.content ?? emptyDraft)
      const problems = publishProblems(content, d?.checklist ?? {})
      if (problems.length) throw new ApiError(422, 'not_ready', problems.join(' '))
      const latest = await currentNotice(sql, a.id), hash = sha256(canonical(content))
      if (latest?.content_hash === hash) throw conflict('no_change', 'Nothing changed since the last version.')
      const version = (latest?.version ?? 0) + 1, widened = noticeWidening(latest?.content, content)
      await sql.query('INSERT INTO notice_versions (id, app_id, version, content, content_hash, widened, published_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [crypto.randomUUID(), a.id, version, JSON.stringify(content), hash, JSON.stringify(widened), ctx.now()])
      // The checklist belongs to one version, so the next draft must be checked again.
      await sql.query(`UPDATE notice_drafts SET checklist = '{}' WHERE app_id = $1`, [a.id])
      await log(sql, s.orgId, 'notice.published', { app: a.id, version, noticeHash: hash, widerUse: widened.length > 0 })
      return { version, widerUse: widened }
    })
    return send(reply, 201, out)
  })
  app.get<{ Params: { id: string } }>('/org/notices/:id', { schema: params }, async (req) => {
    const s = await member(req)
    const v = (await ctx.db.query('SELECT n.* FROM notice_versions n JOIN apps a ON a.id = n.app_id WHERE n.id = $1 AND a.org_id = $2', [req.params.id, s.orgId])).rows[0]
    if (!v) throw notFound('notice')
    return { id: v.id, version: v.version, publishedAt: v.published_at, widerUse: v.widened, hash: v.content_hash, ...v.content }
  })

  // ---- Consent records and history ----

  const RECORDS = `SELECT c.*, n.content AS seen_content, n.version AS seen_version, n.content_hash AS seen_hash, a.id AS app_id, a.name AS app_name, p.code
    FROM consents c JOIN notice_versions n ON n.id = c.notice_version_id JOIN subjects s ON s.id = c.subject_id JOIN apps a ON a.id = s.app_id JOIN purposes p ON p.id = c.purpose_id WHERE a.org_id = $1`
  const recordView = async (r: Row) => {
    const latest = (await currentNotice(ctx.db, r.app_id))!.content as NoticeContent
    return {
      id: r.id, person: r.subject_id, app: { id: r.app_id, name: r.app_name }, purpose: r.code, language: r.language, noticeVersion: r.seen_version,
      state: stateOf(factsOf(r), latest.purposes.find((p) => p.id === r.purpose_id), ctx.now()), decidedAt: r.decided_at, expiresAt: r.expires_at,
    }
  }
  const date = { type: 'string', format: 'date-time' }
  app.get<{ Querystring: Record<string, string> }>('/org/records', {
    schema: { querystring: { type: 'object', additionalProperties: false, properties: { app: shape.uuid, purpose: shape.code, state: { enum: ['granted', 'declined', 'withdrawn', 'expired', 'renewal_required'] }, from: date, to: date, person: shape.text(60) } } },
  }, async (req) => {
    const s = await member(req), q = req.query, args: unknown[] = [s.orgId]
    const where = [['app', 'a.id ='], ['purpose', 'p.code ='], ['person', 'c.subject_id ='], ['from', 'c.decided_at >='], ['to', 'c.decided_at <=']]
      .filter(([k]) => q[k!]).map(([k, sql]) => { args.push(q[k!]); return ` AND ${sql} $${args.length}` }).join('')
    // The live state depends on time and on the newest notice, so it is filtered after it is worked out.
    const rows = (await ctx.db.query(`${RECORDS}${where} ORDER BY c.decided_at DESC LIMIT 1000`, args)).rows
    const views = (await Promise.all(rows.map(recordView))).filter((v) => !q.state || v.state === q.state)
    return { records: views.slice(0, 200), more: views.length > 200 || rows.length === 1000 }
  })
  app.get<{ Params: { id: string } }>('/org/records/:id', { schema: params }, async (req) => {
    const s = await member(req)
    const r = (await ctx.db.query(`${RECORDS} AND c.id = $2`, [s.orgId, req.params.id])).rows[0]
    if (!r) throw notFound('record')
    const events = (await ctx.db.query(`SELECT seq, at, type, payload FROM ledger WHERE org_id = $1 AND subject = $2 AND payload->>'purpose' = $3 ORDER BY seq DESC`, [s.orgId, r.subject_id, r.code])).rows
    return {
      ...(await recordView(r)), notice: r.seen_content, noticeHash: r.seen_hash,
      events: events.map((e) => ({ position: e.seq, at: e.at, type: e.type, noticeVersion: e.payload.noticeVersion, language: e.payload.language })),
    }
  })
  app.get<{ Querystring: { before?: string } }>('/org/history', { schema: { querystring: { type: 'object', properties: { before: { type: 'string', pattern: '^[0-9]{1,9}$' } } } } }, async (req) => {
    const s = await member(req)
    return (await ctx.db.query('SELECT * FROM ledger WHERE org_id = $1 AND seq < $2 ORDER BY seq DESC LIMIT 50', [s.orgId, Number(req.query.before ?? 2 ** 31 - 1)])).rows
      .map((r) => ({ position: r.seq, at: r.at, type: r.type, role: r.actor, person: r.subject, details: r.payload, hash: r.hash }))
  })
  app.post('/org/history/verify', async (req) => {
    const s = await member(req)
    return ctx.checkpoints.verify(ctx.db, s.orgId, ctx.now())
  })
  app.post('/org/history/checkpoint', async (req, reply) => {
    const s = await member(req)
    return send(reply, 201, await ctx.checkpoints.create(ctx.db, s.orgId, ctx.now()))
  })
}
