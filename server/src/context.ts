import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Db, Row, Sql } from './db.ts'
import type { Checkpoints } from './ledger.ts'
import { randomToken, sha256, type Signer } from './crypto.ts'
import { ApiError } from './errors.ts'
import type { ConsentFacts, NoticeContent } from './domain.ts'

export interface Config {
  /** Public address of this server. Also the issuer of every signed message. */
  publicUrl: string
  /** Development only: allow http and private addresses for return links and alerts. */
  allowInsecureUrls: boolean
  /** Optional browser copy of Consent Keeper, offered on the "get the app" page. */
  webAppUrl?: string | undefined
  installUrl?: string | undefined
  androidPackage: string
  androidFingerprints: string[]
  rateLimit: boolean
}
export interface Mail { to: string; subject: string; text: string }
export interface Ctx {
  db: Db
  signer: Signer
  checkpoints: Checkpoints
  config: Config
  now: () => Date
  sendMail: (m: Mail) => Promise<void>
  /** Sends waiting alerts soon. Never throws and never delays the caller. */
  kickAlerts: () => void
}

export const LIMITS = {
  requestMinutes: 10, resetMinutes: 15, decisionSeconds: 30, accessTokenSeconds: 300,
  lockAfter: 5, lockMinutes: 15, reauthMinutes: 5, personSessionDays: 30, memberSessionHours: 12, overlapHours: 24,
}
export const plus = (d: Date, ms: number) => new Date(d.getTime() + ms)
export const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR

export interface Session { id: string; personId: string | null; memberId: string | null; orgId: string | null; role: 'person' | 'admin' | 'auditor'; reauthAt: Date | null }

export async function readSession(ctx: Ctx, req: FastifyRequest): Promise<Session> {
  const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
  const denied = new ApiError(401, 'signed_out', 'Please sign in again.')
  if (!token) throw denied
  const r = (await ctx.db.query(
    `SELECT s.*, m.org_id, m.role FROM sessions s LEFT JOIN members m ON m.id = s.member_id WHERE s.token_hash = $1`, [sha256(token)],
  )).rows[0]
  const now = ctx.now()
  if (!r || r.expires_at <= now) throw denied
  if (now.getTime() - r.last_seen.getTime() > MIN) await ctx.db.query('UPDATE sessions SET last_seen = $2 WHERE id = $1', [r.id, now])
  return { id: r.id, personId: r.person_id, memberId: r.member_id, orgId: r.org_id, role: r.person_id ? 'person' : r.role, reauthAt: r.reauth_at }
}

export async function startSession(ctx: Ctx, sql: Sql, who: { personId?: string; memberId?: string }, device: string) {
  const token = randomToken(), now = ctx.now()
  const expires = plus(now, who.personId ? LIMITS.personSessionDays * DAY : LIMITS.memberSessionHours * HOUR)
  await sql.query(
    `INSERT INTO sessions (id, token_hash, person_id, member_id, device, created_at, last_seen, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$6,$7)`,
    [crypto.randomUUID(), sha256(token), who.personId ?? null, who.memberId ?? null, device.slice(0, 80) || 'Unknown device', now, expires],
  )
  return token
}

export const currentNotice = async (sql: Sql, appId: string): Promise<Row | undefined> =>
  (await sql.query('SELECT * FROM notice_versions WHERE app_id = $1 ORDER BY version DESC LIMIT 1', [appId])).rows[0]

/** Turns a consents row joined with the notice it was given for into plain facts for the rules. */
export function factsOf(row: Row | undefined): ConsentFacts | undefined {
  if (!row) return undefined
  const seen = (row.seen_content as NoticeContent).purposes.find((p) => p.id === row.purpose_id)!
  return { state: row.state, expiresAt: row.expires_at, seen }
}
export const CONSENT_SELECT = `SELECT c.*, n.content AS seen_content, n.version AS seen_version, n.content_hash AS seen_hash
  FROM consents c JOIN notice_versions n ON n.id = c.notice_version_id`

export type Body = Record<string, any>
export const send = (reply: FastifyReply, status: number, body?: unknown) => reply.code(status).send(body)

const s = (max: number, min = 1) => ({ type: 'string', minLength: min, maxLength: max })
/** Small JSON Schema helpers. Unknown fields are refused so mistakes show early. */
export const shape = {
  text: s, email: { type: 'string', format: 'email', maxLength: 200 }, password: s(200, 10), uuid: { type: 'string', format: 'uuid' },
  list: (items: object, max: number, min = 1) => ({ type: 'array', items, minItems: min, maxItems: max, uniqueItems: true }),
  int: (min: number, max: number) => ({ type: 'integer', minimum: min, maximum: max }),
  code: { type: 'string', pattern: '^[a-z][a-z0-9_]{1,39}$' }, bool: { type: 'boolean' },
}
export const body = (required: Record<string, object>, optional: Record<string, object> = {}) => ({
  body: { type: 'object', additionalProperties: false, required: Object.keys(required), properties: { ...required, ...optional } },
})
