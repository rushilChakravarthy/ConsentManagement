import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'
import type { Ctx, Mail } from '../src/context.ts'
import { deliverAlerts } from '../src/alerts.ts'
import { loadSigner } from '../src/crypto.ts'
import { openDb } from '../src/db.ts'
import { Checkpoints } from '../src/ledger.ts'
import { buildServer } from '../src/server.ts'

export const URL_ = 'http://platform.test'
/** A full platform in memory with a clock the test controls. Set TEST_DATABASE_URL to use real PostgreSQL. */
export async function platform() {
  let url: string | undefined
  if (process.env.TEST_DATABASE_URL) {
    const admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL }), name = `ck_${crypto.randomUUID().replaceAll('-', '')}`
    await admin.connect()
    await admin.query(`CREATE DATABASE ${name}`)
    await admin.end()
    const u = new URL(process.env.TEST_DATABASE_URL)
    u.pathname = name
    url = u.toString()
  }
  const dir = mkdtempSync(join(tmpdir(), 'ck-')), clock = { t: Date.parse('2027-01-10T10:00:00Z') }, mails: Mail[] = []
  const signer = await loadSigner(URL_, {}), db = await openDb({ url })
  const ctx: Ctx = {
    db, signer, checkpoints: new Checkpoints(dir, signer), now: () => new Date(clock.t), kickAlerts() {},
    sendMail: async (m) => { mails.push(m) },
    config: { publicUrl: URL_, allowInsecureUrls: false, androidPackage: 'x', androidFingerprints: [], rateLimit: false },
  }
  const app = await buildServer(ctx)
  const call = async (method: string, path: string, token?: string | null, payload?: unknown) => {
    const r = await app.inject({ method: method as any, url: path, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload === undefined ? {} : { payload: payload as any }) })
    let data: any = r.body
    try { data = JSON.parse(r.body) } catch {}
    return { status: r.statusCode, data }
  }
  const ok = async (...a: Parameters<typeof call>) => {
    const r = await call(...a)
    if (r.status >= 300) throw new Error(`${a[0]} ${a[1]} -> ${r.status} ${JSON.stringify(r.data)}`)
    return r.data
  }
  /** Lets the SDK talk to this in-memory server as if over the network. */
  const net = { down: false }
  const fetcher = (async (input: any, init: any = {}) => {
    if (net.down) throw new TypeError('network down')
    const r = await app.inject({ method: init.method ?? 'GET', url: String(input).slice(URL_.length), headers: init.headers, payload: init.body })
    return new Response(r.body || null, { status: r.statusCode, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  return { ctx, app, clock, mails, call, ok, fetcher, net, alerts: (f: typeof fetch) => deliverAlerts(ctx, f), close: async () => { await app.close(); await db.close() } }
}
export type Platform = Awaited<ReturnType<typeof platform>>

export const PASSWORD = 'correct horse battery'
let n = 0
export const uniq = () => `${++n}`
export async function person(p: Platform) {
  return (await p.ok('POST', '/auth/person/sign-up', null, { email: `person${uniq()}@example.test`, name: 'Meera', password: PASSWORD })).token as string
}

const both = (s: string) => ({ en: s, hi: `${s} (हिन्दी)` })
export const CHECKED = { short_sentences: true, no_jargon: true, says_what_and_why: true, says_how_to_withdraw: true, same_meaning: true }
/** An organization with one app, two purposes (offers, analytics), a published notice and a credential. */
export async function organization(p: Platform, name = `Shop ${uniq()}`) {
  const email = `admin${uniq()}@example.test`
  const { token } = await p.ok('POST', '/auth/organization/sign-up', null, { organization: name, email, password: PASSWORD })
  const app = await p.ok('POST', '/org/apps', token, { name: 'Shop', returnUrl: 'https://shop.test/return', alertUrl: 'https://1.1.1.1/alerts' })
  const cred = await p.ok('POST', `/org/apps/${app.id}/credentials`, token, {})
  const purposes: any = {}
  for (const [code, dataTypes] of [['offers', ['purchase_history', 'email']], ['analytics', ['app_usage']]] as const)
    purposes[code] = await p.ok('POST', '/org/purposes', token, { code, name: code, dataTypes, recipients: ['Shop'], retentionDays: 90, consentDays: 365 })
  const publish = async (extra: { title?: string; purposes?: string[] } = {}) => {
    await p.ok('PUT', `/org/apps/${app.id}/notice`, token, {
      languages: ['en', 'hi'], title: both(extra.title ?? 'How we use your data'), body: both('We ask first.'), checklist: CHECKED,
      purposes: (extra.purposes ?? ['offers', 'analytics']).map((c) => ({ id: purposes[c].id, title: both(c), description: both(`Use for ${c}`) })),
    })
    return p.ok('POST', `/org/apps/${app.id}/notice/publish`, token)
  }
  await publish()
  const editPurpose = (code: string, change: object) => {
    const { id, code: _c, retired: _r, ...rest } = purposes[code]
    return p.ok('PUT', `/org/purposes/${id}`, token, { ...rest, ...change })
  }
  return { name, email, token, app, cred, purposes, publish, editPurpose }
}
export type Org = Awaited<ReturnType<typeof organization>>
export const accessToken = async (p: Platform, cred: { clientId: string; clientSecret: string }) =>
  (await p.ok('POST', '/oauth/token', null, { grant_type: 'client_credentials', client_id: cred.clientId, client_secret: cred.clientSecret })).access_token as string

/** Runs the whole request, answer and return journey. Leaves the person's subject id for that app. */
export async function answer(p: Platform, o: Org, who: string, choices: Record<string, boolean>) {
  const at = await accessToken(p, o.cred)
  const r = await p.ok('POST', '/v1/consent-requests', at, { purposes: Object.keys(choices), state: 'state-1234' })
  const open = await p.ok('POST', `/me/requests/${r.id}/open`, who)
  const { returnUrl } = await p.ok('POST', `/me/requests/${r.id}/answer`, who, { noticeVersion: open.noticeVersion, language: 'en', choices })
  const code = new URL(returnUrl).searchParams.get('code')!
  const result = await p.ok('POST', `/v1/consent-requests/${r.id}/result`, at, { code })
  return { at, requestId: r.id as string, code, returnUrl: returnUrl as string, result, subject: result.subject as string }
}
export const verify = (p: Platform, at: string, subject: string, purpose = 'offers', dataTypes = ['email']) => p.ok('POST', '/v1/verify', at, { subject, purpose, dataTypes })
