import { timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Row } from './db.ts'
import { body, type Body, type Ctx, currentNotice, factsOf, LIMITS, MIN, plus, send, shape } from './context.ts'
import { randomToken, sha256 } from './crypto.ts'
import { decide, needsAnswer, type NoticeContent, stateOf } from './domain.ts'
import { ApiError, invalid, notFound } from './errors.ts'
import { consentRow } from './consents.ts'

/** The consent protocol, version 1. Written for other applications: see docs/protocol.md. */
export function protocolRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/.well-known/jwks.json', async (_req, reply) => reply.header('cache-control', 'public, max-age=300').send(ctx.signer.jwks))

  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, text, done) => done(null, Object.fromEntries(new URLSearchParams(text as string))))

  const same = (a: string, b: string) => timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)))
  const liveCredential = async (clientId: string): Promise<Row> => {
    const c = (await ctx.db.query('SELECT c.*, a.status, a.name, a.org_id FROM credentials c JOIN apps a ON a.id = c.app_id WHERE c.id = $1', [clientId])).rows[0]
    if (!c) throw new ApiError(401, 'invalid_client', 'The client id or secret is wrong.')
    return c
  }
  const assertUsable = (c: Row) => {
    if (c.revoked_at) throw new ApiError(401, 'credential_revoked', 'This credential was revoked. Create a new one in Consent Keeper.')
    if (c.expires_at && c.expires_at <= ctx.now()) throw new ApiError(401, 'credential_ended', 'This credential was replaced and has ended. Use the new one.')
  }

  /** OAuth 2.0 client credentials (RFC 6749, section 4.4). */
  app.post<{ Body: Body }>('/oauth/token', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const basic = /^Basic (\S+)$/i.exec(req.headers.authorization ?? '')?.[1]
    let id = req.body?.client_id, secret = req.body?.client_secret
    if (basic) {
      const [a, ...b] = Buffer.from(basic, 'base64').toString().split(':')
      try { id = decodeURIComponent(a!); secret = decodeURIComponent(b.join(':')) } catch { id = undefined }
    }
    if (req.body?.grant_type !== 'client_credentials') throw invalid('Set grant_type to client_credentials.', 'unsupported_grant_type')
    if (typeof id !== 'string' || typeof secret !== 'string') throw new ApiError(401, 'invalid_client', 'Send the client id and secret.')
    const c = await liveCredential(id)
    if (!same(c.secret_hash, sha256(secret))) throw new ApiError(401, 'invalid_client', 'The client id or secret is wrong.')
    assertUsable(c)
    const now = ctx.now()
    const access_token = await ctx.signer.sign({ sub: c.app_id, client_id: c.id }, { audience: ctx.config.publicUrl, issuedAt: now, expiresAt: plus(now, LIMITS.accessTokenSeconds * 1000), type: 'at+jwt' })
    return reply.header('cache-control', 'no-store').send({ access_token, token_type: 'Bearer', expires_in: LIMITS.accessTokenSeconds })
  })

  /** The credential is read from the database on every call, so revoking it works on the very next one. */
  const caller = async (req: FastifyRequest) => {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
    if (!token) throw new ApiError(401, 'token_missing', 'Send the access token in the Authorization header.')
    const claims = await ctx.signer.verify(token, { audience: ctx.config.publicUrl, type: 'at+jwt', now: ctx.now() })
      .catch(() => { throw new ApiError(401, 'token_invalid', 'The access token is wrong or has ended. Ask for a new one.') })
    const c = await liveCredential(claims.client_id)
    assertUsable(c)
    return { appId: c.app_id as string, orgId: c.org_id as string, name: c.name as string, active: c.status === 'active' }
  }

  app.get('/v1/connection', async (req) => {
    const c = await caller(req), notice = await currentNotice(ctx.db, c.appId)
    return {
      ok: true, app: { id: c.appId, name: c.name, status: c.active ? 'active' : 'suspended' }, protocol: '1.0',
      noticeVersion: notice?.version ?? null, purposes: notice ? (notice.content as NoticeContent).purposes.map((p) => p.code) : [],
    }
  })

  const results = async (subjectId: string, notice: Row, codes: string[]) => Object.fromEntries(await Promise.all(
    (notice.content as NoticeContent).purposes.filter((p) => codes.includes(p.code)).map(async (p) => [p.code, stateOf(factsOf(await consentRow(ctx.db, subjectId, p.id)), p, ctx.now())])))

  app.post<{ Body: Body }>('/v1/consent-requests', {
    schema: body({ purposes: shape.list(shape.code, 20), state: shape.text(200, 8) }, { subject: shape.text(60) }),
  }, async (req, reply) => {
    const c = await caller(req), b = req.body, now = ctx.now()
    if (!c.active) throw new ApiError(403, 'app_suspended', 'This app is suspended.')
    const notice = await currentNotice(ctx.db, c.appId)
    if (!notice) throw new ApiError(409, 'no_notice', 'Publish a privacy notice for this app first.')
    const retired = (await ctx.db.query('SELECT id FROM purposes WHERE org_id = $1 AND retired_at IS NOT NULL', [c.orgId])).rows.map((r) => r.id)
    const offered = (notice.content as NoticeContent).purposes.filter((p) => !retired.includes(p.id))
    const unknown = b.purposes.filter((code: string) => !offered.some((p) => p.code === code))
    if (unknown.length) throw invalid(`Not in the published notice: ${unknown.join(', ')}.`, 'unknown_purpose')
    if (b.subject) {
      const s = (await ctx.db.query('SELECT id FROM subjects WHERE id = $1 AND app_id = $2', [b.subject, c.appId])).rows[0]
      if (!s) throw notFound('person')
      const asks = await Promise.all(offered.filter((p) => b.purposes.includes(p.code)).map(async (p) => needsAnswer(factsOf(await consentRow(ctx.db, s.id, p.id)), p, now)))
      if (!asks.some(Boolean)) return { status: 'answered', subject: s.id, purposes: await results(s.id, notice, b.purposes) }
    }
    const id = `req_${randomToken(24)}`, expires = plus(now, LIMITS.requestMinutes * MIN)
    await ctx.db.query('INSERT INTO consent_requests (id, app_id, purpose_codes, state, created_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6)', [id, c.appId, b.purposes, b.state, now, expires])
    return send(reply, 201, { status: 'pending', id, url: `${ctx.config.publicUrl}/r/${id}`, expiresAt: expires })
  })

  const ownRequest = async (appId: string, id: string) => {
    const r = (await ctx.db.query('SELECT r.*, a.return_url FROM consent_requests r JOIN apps a ON a.id = r.app_id WHERE r.id = $1 AND r.app_id = $2', [id, appId])).rows[0]
    if (!r) throw notFound('request')
    return r
  }
  app.get<{ Params: { id: string } }>('/v1/consent-requests/:id', async (req) => {
    const c = await caller(req), r = await ownRequest(c.appId, req.params.id)
    return { id: r.id, status: r.status === 'pending' && r.expires_at <= ctx.now() ? 'no_choice' : r.status }
  })
  app.post<{ Params: { id: string }; Body: Body }>('/v1/consent-requests/:id/result', { schema: body({ code: shape.text(100) }) }, async (req) => {
    const c = await caller(req), r = await ownRequest(c.appId, req.params.id), now = ctx.now()
    const bad = new ApiError(400, 'code_invalid', 'The code is wrong, was already used, or has ended.')
    if (r.status !== 'completed' || !same(r.code_hash, sha256(req.body.code)) || +now - +r.finished_at > LIMITS.requestMinutes * MIN) throw bad
    const used = await ctx.db.query('UPDATE consent_requests SET code_used_at = $2 WHERE id = $1 AND code_used_at IS NULL RETURNING id', [r.id, now])
    if (!used.rows.length) throw bad
    return { status: 'completed', subject: r.subject_id, purposes: await results(r.subject_id, (await currentNotice(ctx.db, c.appId))!, r.purpose_codes) }
  })

  /** Answers one question: may this app do this, for this person, with this data, now? */
  app.post<{ Body: Body }>('/v1/verify', { schema: body({ subject: shape.text(60), purpose: shape.code, dataTypes: shape.list(shape.code, 20) }) }, async (req, reply) => {
    const c = await caller(req), b = req.body, now = ctx.now()
    const p = (await ctx.db.query('SELECT id, retired_at FROM purposes WHERE org_id = $1 AND code = $2', [c.orgId, b.purpose])).rows[0]
    const notice = await currentNotice(ctx.db, c.appId)
    const current = p && (notice?.content as NoticeContent | undefined)?.purposes.find((x) => x.id === p.id)
    // The subject must belong to this app, so consent given to one app never helps another.
    const known = (await ctx.db.query('SELECT 1 FROM subjects WHERE id = $1 AND app_id = $2', [b.subject, c.appId])).rows.length > 0
    const row = known && p ? await consentRow(ctx.db, b.subject, p.id) : undefined
    const consent = factsOf(row)
    const { allow, reason } = decide({ appActive: c.active, retired: !!p?.retired_at, current, consent, dataTypes: b.dataTypes, now })
    let expiresAt = plus(now, LIMITS.decisionSeconds * 1000)
    if (allow && consent!.expiresAt && consent!.expiresAt < expiresAt) expiresAt = consent!.expiresAt
    const decision = await ctx.signer.sign(
      { sub: b.subject, purpose: b.purpose, data_types: b.dataTypes, decision: allow ? 'allow' : 'deny', reason, notice_version: row?.seen_version ?? null },
      { audience: c.appId, issuedAt: now, expiresAt, type: 'consent-decision+jwt' })
    return reply.header('cache-control', 'no-store').send({ allow, reason, expiresAt, decision })
  })
}
