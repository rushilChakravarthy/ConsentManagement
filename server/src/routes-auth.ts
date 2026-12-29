import type { FastifyInstance } from 'fastify'
import { body, type Body, type Ctx, LIMITS, MIN, plus, readSession, send, shape, startSession } from './context.ts'
import { checkPassword, hashPassword, randomToken, sha256 } from './crypto.ts'
import { ApiError, conflict } from './errors.ts'
import { append } from './ledger.ts'

const email = (s: string) => s.trim().toLowerCase()
const taken = () => conflict('email_taken', 'An account with this email already exists. Sign in instead.')

export function authRoutes(app: FastifyInstance, ctx: Ctx) {
  const strict = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }

  app.post<{ Body: Body }>('/auth/person/sign-up', { ...strict, schema: body({ email: shape.email, name: shape.text(80), password: shape.password }, { device: shape.text(80) }) }, async (req, reply) => {
    const b = req.body, id = crypto.randomUUID(), hash = await hashPassword(b.password)
    const token = await ctx.db.tx(async (sql) => {
      const { rows } = await sql.query('INSERT INTO people (id, email, name, password_hash, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id',
        [id, email(b.email), b.name.trim(), hash, ctx.now()])
      if (!rows.length) throw taken()
      return startSession(ctx, sql, { personId: id }, b.device ?? '')
    })
    return send(reply, 201, { token, role: 'person' })
  })

  app.post<{ Body: Body }>('/auth/organization/sign-up', { ...strict, schema: body({ organization: shape.text(80), email: shape.email, password: shape.password }, { device: shape.text(80) }) }, async (req, reply) => {
    const b = req.body, orgId = crypto.randomUUID(), id = crypto.randomUUID(), hash = await hashPassword(b.password), now = ctx.now()
    const token = await ctx.db.tx(async (sql) => {
      const org = await sql.query('INSERT INTO orgs (id, name, created_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id', [orgId, b.organization.trim(), now])
      if (!org.rows.length) throw conflict('organization_taken', 'An organization with this name already exists.')
      const m = await sql.query(`INSERT INTO members (id, org_id, email, password_hash, role, created_at) VALUES ($1,$2,$3,$4,'admin',$5) ON CONFLICT DO NOTHING RETURNING id`,
        [id, orgId, email(b.email), hash, now])
      if (!m.rows.length) throw taken()
      await append(sql, orgId, now, { type: 'organization.created', actor: 'admin', payload: {} })
      return startSession(ctx, sql, { memberId: id }, b.device ?? '')
    })
    return send(reply, 201, { token, role: 'admin' })
  })

  app.post<{ Body: Body }>('/auth/sign-in', { ...strict, schema: body({ as: { enum: ['person', 'organization'] }, email: shape.email, password: shape.text(200) }, { device: shape.text(80) }) }, async (req) => {
    const b = req.body, table = b.as === 'person' ? 'people' : 'members'
    const user = (await ctx.db.query(`SELECT * FROM ${table} WHERE email = $1`, [email(b.email)])).rows[0]
    await verifyPassword(ctx, table, user, b.password)
    const token = await startSession(ctx, ctx.db, b.as === 'person' ? { personId: user!.id } : { memberId: user!.id }, b.device ?? '')
    return { token, role: b.as === 'person' ? 'person' : user!.role }
  })

  app.post('/auth/sign-out', async (req, reply) => {
    const s = await readSession(ctx, req)
    await ctx.db.query('DELETE FROM sessions WHERE id = $1', [s.id])
    return send(reply, 204)
  })

  app.post<{ Body: Body }>('/auth/forgot', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } }, schema: body({ email: shape.email }) }, async (req, reply) => {
    const p = (await ctx.db.query('SELECT id, email FROM people WHERE email = $1', [email(req.body.email)])).rows[0]
    if (p) {
      const token = randomToken()
      await ctx.db.query('DELETE FROM password_resets WHERE person_id = $1', [p.id])
      await ctx.db.query('INSERT INTO password_resets (token_hash, person_id, expires_at) VALUES ($1,$2,$3)', [sha256(token), p.id, plus(ctx.now(), LIMITS.resetMinutes * MIN)])
      void ctx.sendMail({
        to: p.email, subject: 'Reset your Consent Keeper password',
        text: `Open this link on your phone to choose a new password. It works once and ends in ${LIMITS.resetMinutes} minutes.\n\n${ctx.config.publicUrl}/reset?token=${token}\n\nIf you did not ask for this, ignore this email.`,
      }).catch((e) => req.log.error({ err: e.message }, 'mail failed'))
    }
    return send(reply, 202, { message: 'If that account exists, a link is on its way.' })
  })

  app.post<{ Body: Body }>('/auth/reset', { ...strict, schema: body({ token: shape.text(100), password: shape.password }) }, async (req, reply) => {
    const hash = await hashPassword(req.body.password)
    await ctx.db.tx(async (sql) => {
      const r = (await sql.query('UPDATE password_resets SET used_at = $2 WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2 RETURNING person_id', [sha256(req.body.token), ctx.now()])).rows[0]
      if (!r) throw new ApiError(400, 'link_invalid', 'This link was already used or has ended. Ask for a new one.')
      await sql.query('UPDATE people SET password_hash = $2, failed_attempts = 0, locked_until = NULL WHERE id = $1', [r.person_id, hash])
      await sql.query('DELETE FROM sessions WHERE person_id = $1', [r.person_id])
    })
    return send(reply, 204)
  })
}

export async function verifyPassword(ctx: Ctx, table: 'people' | 'members', user: Record<string, any> | undefined, password: string) {
  const now = ctx.now()
  const ok = await checkPassword(password, user?.password_hash)
  if (user?.locked_until && user.locked_until > now)
    throw new ApiError(429, 'locked', `Too many wrong tries. Wait ${Math.ceil((user.locked_until - +now) / MIN)} minutes, then try again.`)
  if (!ok) {
    if (user)
      await ctx.db.query(
        `UPDATE ${table} SET failed_attempts = CASE WHEN failed_attempts + 1 >= $2 THEN 0 ELSE failed_attempts + 1 END,
           locked_until = CASE WHEN failed_attempts + 1 >= $2 THEN $3::timestamptz ELSE locked_until END WHERE id = $1`,
        [user.id, LIMITS.lockAfter, plus(now, LIMITS.lockMinutes * MIN)])
    throw new ApiError(401, 'wrong_sign_in', 'The email or password is not right.')
  }
  await ctx.db.query(`UPDATE ${table} SET failed_attempts = 0, locked_until = NULL WHERE id = $1`, [user!.id])
}
