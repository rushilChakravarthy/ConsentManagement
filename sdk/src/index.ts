import { createLocalJWKSet, type JSONWebKeySet, jwtVerify } from 'jose'

export interface ConsentClientOptions {
  /** Address of the Consent Keeper server, exactly as it appears in its signed messages. */
  baseUrl: string
  clientId: string
  /** Keep this on your server. Never put it in a phone or browser app. */
  clientSecret: string
  timeoutMs?: number
  /** For tests. */
  fetch?: typeof fetch
  now?: () => number
}
export interface Check { subject: string; purpose: string; dataTypes: string[] }
export interface Answer {
  allow: boolean
  /** Why: `consent_granted`, a reason from the platform, or `platform_unreachable`. */
  reason: string
  /** True when this came from the short-term cache. */
  cached: boolean
}
export type ConsentState = 'requested' | 'granted' | 'declined' | 'withdrawn' | 'expired' | 'renewal_required'
export type RequestStarted =
  | { status: 'pending'; id: string; url: string; expiresAt: string }
  | { status: 'answered'; subject: string; purposes: Record<string, ConsentState> }
export interface RequestResult { status: 'completed'; subject: string; purposes: Record<string, ConsentState> }

export class ConsentError extends Error {
  code: string
  status: number
  constructor(code: string, message: string, status = 0) {
    super(message)
    this.name = 'ConsentError'
    this.code = code
    this.status = status
  }
}

const MAX_CACHE_MS = 30_000
const CLOCK_TOLERANCE_S = 5
const MAX_CACHED = 10_000

/**
 * Asks Consent Keeper before personal data is used, and denies whenever it cannot be sure.
 *
 * An "allow" is reused for at most 30 seconds from the moment the question was sent,
 * so a withdrawal always takes effect well within the 60-second limit even if every
 * alert is lost. A "deny" is never reused.
 */
export class ConsentClient {
  #o: Required<Omit<ConsentClientOptions, 'fetch' | 'now'>>
  #fetch: typeof fetch
  #now: () => number
  #token: { value: string; until: number; appId: string } | null = null
  #tokenRequest: Promise<{ value: string; until: number; appId: string }> | null = null
  #keys: { set: ReturnType<typeof createLocalJWKSet>; at: number } | null = null
  #cache = new Map<string, { until: number; subject: string }>()
  #changes = new Map<string, number>()
  #changeCount = 0

  constructor(o: ConsentClientOptions) {
    this.#o = { timeoutMs: 2000, ...o, baseUrl: o.baseUrl.replace(/\/$/, '') }
    this.#fetch = o.fetch ?? fetch
    this.#now = o.now ?? Date.now
  }

  /** Starts a consent request. Open `url` on the person's phone, or use the answer you already have. */
  requestConsent(o: { purposes: string[]; state: string; subject?: string }): Promise<RequestStarted> {
    return this.#api('POST', '/v1/consent-requests', o)
  }
  /** Exchanges the one-time code from the return link for the person's choices. */
  async getResult(requestId: string, code: string): Promise<RequestResult> {
    const r: RequestResult = await this.#api('POST', `/v1/consent-requests/${encodeURIComponent(requestId)}/result`, { code })
    this.forget(r.subject)
    return r
  }
  testConnection(): Promise<{ ok: true; app: { id: string; name: string; status: string }; protocol: string; noticeVersion: number | null; purposes: string[] }> {
    return this.#api('GET', '/v1/connection')
  }

  /** Never throws. Anything unexpected is a "deny". */
  async check(c: Check): Promise<Answer> {
    const key = JSON.stringify([c.subject, c.purpose, [...c.dataTypes].sort()])
    const asked = this.#now(), hit = this.#cache.get(key)
    if (hit && hit.until > asked) return { allow: true, reason: 'consent_granted', cached: true }
    this.#cache.delete(key)
    try {
      const changeBefore = this.#changeCount
      const res = await this.#api<{ decision: string }>('POST', '/v1/verify', c)
      const d = await this.#verifySigned(res.decision, 'consent-decision+jwt')
      const matches = d.sub === c.subject && d.purpose === c.purpose && Array.isArray(d.data_types)
        && d.data_types.length === c.dataTypes.length && c.dataTypes.every((t) => (d.data_types as string[]).includes(t))
      if (!matches || typeof d.exp !== 'number') return { allow: false, reason: 'answer_mismatch', cached: false }
      if (d.decision !== 'allow') return { allow: false, reason: String(d.reason), cached: false }
      // An alert that arrived while we were asking may be newer than this answer, so do not keep it.
      const changed = (this.#changes.get(c.subject) ?? 0) > changeBefore
      const until = Math.min(asked + MAX_CACHE_MS, d.exp * 1000)
      if (!changed && until > this.#now()) {
        if (this.#cache.size >= MAX_CACHED) this.#cache.delete(this.#cache.keys().next().value!)
        this.#cache.set(key, { until, subject: c.subject })
      }
      return { allow: true, reason: 'consent_granted', cached: false }
    } catch (e) {
      return { allow: false, reason: e instanceof ConsentError ? e.code : 'platform_unreachable', cached: false }
    }
  }

  /** Runs `work` only with consent. Otherwise throws and `work` never starts. */
  async withConsent<T>(c: Check, work: () => T | Promise<T>): Promise<T> {
    const a = await this.check(c)
    if (!a.allow) throw new ConsentError('consent_denied', `Not allowed: ${a.reason}`, 403)
    return work()
  }

  /**
   * Route guard for Express, Connect and Fastify `preHandler`. The protected code does
   * not run without consent. `subject` must come from your own signed-in session, never
   * from the request body.
   */
  guard(o: { purpose: string; dataTypes: string[]; subject: (req: any) => string | null | undefined | Promise<string | null | undefined> }) {
    return async (req: any, res: any, next?: (e?: unknown) => void): Promise<void> => {
      let a: Answer
      try {
        const subject = await o.subject(req)
        a = subject ? await this.check({ subject, purpose: o.purpose, dataTypes: o.dataTypes }) : { allow: false, reason: 'no_consent', cached: false }
      } catch { a = { allow: false, reason: 'platform_unreachable', cached: false } }
      const express = typeof res.setHeader === 'function'
      if (a.allow) { if (express) next?.(); return }
      const payload = { error: { code: 'consent_denied', reason: a.reason, message: 'This needs the person’s consent.' } }
      if (express) { res.statusCode = 403; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(payload)) }
      else await res.code(403).send(payload)
    }
  }

  /**
   * For long jobs. Checks every person again just before their batch, so someone who
   * withdraws midway is skipped from then on. Keep each batch under 25 seconds.
   */
  async runInBatches<T extends { subject: string }>(items: T[], o: { purpose: string; dataTypes: string[]; size?: number }, work: (batch: T[]) => Promise<void>) {
    const skipped: { subject: string; reason: string }[] = []
    let done = 0
    for (let i = 0; i < items.length; i += o.size ?? 50) {
      const batch = items.slice(i, i + (o.size ?? 50))
      const answers = await Promise.all(batch.map((x) => this.check({ subject: x.subject, purpose: o.purpose, dataTypes: o.dataTypes })))
      const allowed = batch.filter((x, n) => answers[n]!.allow || (skipped.push({ subject: x.subject, reason: answers[n]!.reason }), false))
      if (allowed.length) await work(allowed)
      done += allowed.length
    }
    return { done, skipped }
  }

  /** Give this the raw body of an alert. It throws unless the alert is really from Consent Keeper. */
  async handleAlert(token: string): Promise<{ subject: string; purpose: string; state: ConsentState; changedAt: string }> {
    let p
    try { p = await this.#verifySigned(token.trim(), 'consent-alert+jwt') }
    catch { throw new ConsentError('alert_invalid', 'This alert was not signed by Consent Keeper for this app.', 401) }
    this.forget(p.subject as string)
    return { subject: p.subject, purpose: p.purpose, state: p.state, changedAt: p.changedAt } as any
  }
  /** Drops every saved answer about one person. */
  forget(subject: string) {
    this.#changes.delete(subject)
    this.#changes.set(subject, ++this.#changeCount)
    if (this.#changes.size > MAX_CACHED) this.#changes.delete(this.#changes.keys().next().value!)
    for (const [k, v] of this.#cache) if (v.subject === subject) this.#cache.delete(k)
  }

  async #verifySigned(token: string, typ: string) {
    const { appId } = await this.#accessToken()
    const verify = async (fresh: boolean) => (await jwtVerify(token, await this.#jwks(fresh), {
      issuer: this.#o.baseUrl, audience: appId, typ, algorithms: ['EdDSA'], currentDate: new Date(this.#now()), clockTolerance: CLOCK_TOLERANCE_S, requiredClaims: ['exp', 'iat'],
    })).payload as Record<string, unknown>
    try { return await verify(false) } catch (e: any) {
      if (e?.code !== 'ERR_JWKS_NO_MATCHING_KEY') throw new ConsentError('answer_invalid', 'The signature or time of this answer is wrong.')
      return verify(true) // the platform changed its key
    }
  }
  async #jwks(fresh: boolean) {
    if (!this.#keys || fresh || this.#now() - this.#keys.at > 3_600_000) {
      const res = await this.#send('/.well-known/jwks.json', {})
      this.#keys = { set: createLocalJWKSet((await res.json()) as JSONWebKeySet), at: this.#now() }
    }
    return this.#keys.set
  }

  #accessToken() {
    if (this.#token && this.#token.until > this.#now()) return Promise.resolve(this.#token)
    return (this.#tokenRequest ??= (async () => {
      const res = await this.#send('/oauth/token', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ grant_type: 'client_credentials', client_id: this.#o.clientId, client_secret: this.#o.clientSecret }),
      })
      const t = (await res.json()) as { access_token: string; expires_in: number }
      const { sub } = JSON.parse(atob(t.access_token.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/')))
      return (this.#token = { value: t.access_token, until: this.#now() + (t.expires_in - 30) * 1000, appId: sub })
    })().finally(() => { this.#tokenRequest = null }))
  }
  async #api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const call = async () => this.#send(path, {
      method, headers: { authorization: `Bearer ${(await this.#accessToken()).value}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    try { return (await (await call()).json()) as T } catch (e) {
      if (!(e instanceof ConsentError) || e.code !== 'token_invalid') throw e
      this.#token = null
      return (await (await call()).json()) as T
    }
  }
  async #send(path: string, init: RequestInit) {
    let res: Response
    try { res = await this.#fetch(this.#o.baseUrl + path, { ...init, signal: AbortSignal.timeout(this.#o.timeoutMs) }) }
    catch { throw new ConsentError('platform_unreachable', 'Consent Keeper did not answer.') }
    if (res.ok) return res
    const { error } = (await res.json().catch(() => ({}))) as { error?: { code: string; message: string } }
    throw new ConsentError(res.status >= 500 ? 'platform_unreachable' : error?.code ?? 'request_failed', error?.message ?? `Status ${res.status}`, res.status)
  }
}
