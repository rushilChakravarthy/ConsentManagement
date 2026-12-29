import { saved } from './storage'

export const DEFAULT_SERVER = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '')
let server = DEFAULT_SERVER
let token: string | null = null
let onSignedOut: () => void = () => {}

export const connection = {
  get server() { return server },
  async load() { server = await saved.get('server', DEFAULT_SERVER) },
  async setServer(url: string) { server = url.trim().replace(/\/$/, ''); await saved.set('server', server) },
  setToken(t: string | null) { token = t },
  onSignedOut(fn: () => void) { onSignedOut = fn },
}

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) { super(message); this.code = code }
}
/** The phone could not reach the server, so nothing was changed there. */
export const isOffline = (e: unknown) => e instanceof ApiError && e.code === 'offline'

export async function api<T = any>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 10_000), used = token
  let res: Response, text: string
  try {
    res = await fetch(server + path, {
      method, signal: stop.signal,
      headers: { ...(used ? { authorization: `Bearer ${used}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    text = await res.text()
  } catch {
    throw new ApiError('offline', 'offline')
  } finally { clearTimeout(timer) }
  const isJson = res.headers.get('content-type')?.includes('json')
  if (!res.ok) {
    let error = { code: 'server_error', message: 'Something went wrong. Try again.' }
    try { error = JSON.parse(text).error ?? error } catch {}
    if (error.code === 'signed_out' && used && used === token) onSignedOut()
    throw new ApiError(error.code, error.message)
  }
  return (text ? (isJson ? JSON.parse(text) : text) : undefined) as T
}

export type State = 'granted' | 'declined' | 'withdrawn' | 'expired' | 'renewal_required' | 'requested'
export type Text = Record<string, string>
export interface Purpose { id: string; code: string; dataTypes: string[]; recipients: string[]; retentionDays: number; consentDays: number; title: Text; description: Text }
export interface Change { purpose: string; kind: 'new_purpose' | 'new_data' | 'new_recipient' | 'longer_retention'; items: string[] }
export interface Permission {
  id: string; state: State; decidedAt: string; expiresAt: string | null; language: string
  app: { id: string; name: string; organization: string }; purpose: Purpose; noticeVersion: number; currentVersion: number; canGrant: boolean
}
export interface NoticeText { version: number; languages: string[]; title: Text; body: Text }
export interface PermissionDetail extends Permission { seenNotice: NoticeText; current: (NoticeText & { purpose: Purpose; changes: Change[] }) | null }
export type OpenRequest = { answered: true; returnUrl: string } | {
  answered: false; id: string; expiresAt: string; app: { id: string; name: string; organization: string }; noticeVersion: number
  languages: string[]; title: Text; body: Text; purposes: (Purpose & { changes: Change[] })[]; renewal: boolean
}
