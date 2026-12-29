import * as Device from 'expo-device'
import { getLocales } from 'expo-localization'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, AppState, Platform } from 'react-native'
import { api, ApiError, connection, isOffline } from './api'
import { saved, secure } from './storage'
import { type Key, type Lang, say, sayData, sayError } from './words'

export type Role = 'person' | 'admin' | 'auditor'
interface Store {
  ready: boolean
  role: Role | null
  signIn(kind: string, body: Record<string, string>): Promise<Role>
  signOut(): Promise<void>
  lang: Lang
  setLang(l: Lang): void
  t(key: Key, vars?: Record<string, string | number>): string
  data(code: string): string
  date(iso: string, withTime?: boolean): string
  problem(e: unknown): string
  /** Shows a short message and makes a screen reader speak it. */
  announce(message: string): void
  message: string | null
  /** Withdrawals made offline: saved on this phone, not yet confirmed by the server. */
  waiting: string[]
  withdraw(id: string): Promise<'done' | 'waiting'>
  /** Goes up each time a waiting withdrawal is confirmed, so lists can reload. */
  sent: number
}
const Ctx = createContext<Store>(null as never)
export const useStore = () => useContext(Ctx)
const deviceName = () => (Platform.OS === 'web' ? 'Web browser' : [Device.brand, Device.modelName].filter(Boolean).join(' ') || Platform.OS)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false), [role, setRole] = useState<Role | null>(null), [lang, setLangState] = useState<Lang>('en')
  const [message, setMessage] = useState<string | null>(null), [waiting, setWaiting] = useState<string[]>([]), [sent, setSent] = useState(0)
  const queue = useRef<string[]>([]), flushing = useRef(false), hide = useRef<ReturnType<typeof setTimeout>>(undefined)

  const setQueue = useCallback(async (ids: string[]) => { queue.current = ids; setWaiting(ids); await saved.set('waiting', ids) }, [])
  const clear = useCallback(async () => {
    connection.setToken(null)
    await Promise.all([secure.remove('token'), secure.remove('role'), saved.remove('permissions'), setQueue([])])
    setRole(null)
  }, [setQueue])

  useEffect(() => {
    void (async () => {
      await connection.load()
      const [token, r, l, w] = await Promise.all([secure.get('token'), secure.get('role'), saved.get<Lang | null>('lang', null), saved.get<string[]>('waiting', [])])
      setLangState(l ?? (getLocales()[0]?.languageCode === 'hi' ? 'hi' : 'en'))
      if (token && r) { connection.setToken(token); setRole(r as Role); queue.current = w; setWaiting(w) }
      setReady(true)
    })()
    connection.onSignedOut(() => void clear())
  }, [clear])

  const announce = useCallback((m: string) => {
    setMessage(m) // Android and browsers speak it from the live region
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(m)
    clearTimeout(hide.current)
    hide.current = setTimeout(() => setMessage(null), 7000)
  }, [])

  const announceSent = useRef(() => {})
  announceSent.current = () => announce(say(lang, 'waitingSent'))

  const flush = useCallback(async () => {
    if (flushing.current || !queue.current.length) return
    flushing.current = true
    try {
      for (const id of [...queue.current]) {
        try { await api('POST', `/me/permissions/${id}/withdraw`) } catch (e) {
          if (!(e instanceof ApiError && e.code === 'not_found')) return // keep it and try again later
        }
        await setQueue(queue.current.filter((x) => x !== id))
        setSent((n) => n + 1)
        announceSent.current()
      }
    } finally { flushing.current = false }
  }, [setQueue])
  useEffect(() => {
    if (!role || !waiting.length) return
    void flush()
    const timer = setInterval(() => void flush(), 5000)
    const back = AppState.addEventListener('change', (s) => { if (s === 'active') void flush() })
    return () => { clearInterval(timer); back.remove() }
  }, [role, waiting.length, flush])

  const value = useMemo<Store>(() => ({
    ready, role, lang, message, waiting, sent, announce,
    async signIn(path, body) {
      const r = await api<{ token: string; role: Role }>('POST', path, { ...body, device: deviceName() })
      await Promise.all([secure.set('token', r.token), secure.set('role', r.role)])
      connection.setToken(r.token)
      setRole(r.role)
      return r.role
    },
    async signOut() { await api('POST', '/auth/sign-out').catch(() => {}); await clear() },
    setLang(l) { setLangState(l); void saved.set('lang', l) },
    t: (k, v) => say(lang, k, v),
    data: (c) => sayData(lang, c),
    date: (iso, time) => new Date(iso).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...(time ? { hour: 'numeric', minute: '2-digit' } : {}) }),
    problem: (e) => sayError(lang, e instanceof ApiError ? e.code : 'unknown', e instanceof Error ? e.message : 'Something went wrong.'),
    async withdraw(id) {
      try { await api('POST', `/me/permissions/${id}/withdraw`); return 'done' } catch (e) {
        if (!isOffline(e)) throw e
        if (!queue.current.includes(id)) await setQueue([...queue.current, id])
        return 'waiting'
      }
    },
  }), [ready, role, lang, message, waiting, sent, announce, clear, setQueue])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** Loads data when a screen opens, and again whenever `deps` change or `reload` is called. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [value, setValue] = useState<T | null>(null), [error, setError] = useState<unknown>(null), [loading, setLoading] = useState(true)
  const latest = useRef(load), turn = useRef(0)
  latest.current = load
  const reload = useCallback(async () => {
    const mine = ++turn.current
    setLoading(true)
    try { const v = await latest.current(); if (mine === turn.current) { setValue(v); setError(null) } }
    catch (e) { if (mine === turn.current) setError(e) }
    finally { if (mine === turn.current) setLoading(false) }
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void reload() }, deps)
  return { value, error, loading, reload, setValue }
}
