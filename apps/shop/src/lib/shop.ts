import AsyncStorage from '@react-native-async-storage/async-storage'

export const DEFAULT_SERVER = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4100').replace(/\/$/, '')
export const getServer = async () => (await AsyncStorage.getItem('server')) ?? DEFAULT_SERVER
export async function setServer(url: string) { await AsyncStorage.multiSet([['server', url.trim().replace(/\/$/, '')]]); await AsyncStorage.removeItem('session') }

async function request(method: string, path: string, token: string | null, body?: unknown) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 10_000)
  try {
    const r = await fetch((await getServer()) + path, {
      method, signal: stop.signal, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
    })
    return { status: r.status, data: await r.json() }
  } catch { throw new Error('The shop could not be reached. Check your connection and try again.') } finally { clearTimeout(timer) }
}
let opening: Promise<string> | null = null
const session = () => (opening ??= (async () => {
  const kept = await AsyncStorage.getItem('session')
  if (kept) return kept
  const { data } = await request('POST', '/session', null)
  await AsyncStorage.setItem('session', data.token)
  return data.token as string
})().finally(() => { opening = null }))

export async function shop<T = any>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let r = await request(method, path, await session(), body)
  if (r.status === 401) { await AsyncStorage.removeItem('session'); r = await request(method, path, await session(), body) }
  if (r.status >= 400) throw new Error(r.data?.error?.message ?? 'Something went wrong. Try again.')
  return r.data
}
export interface Item { id: string; name: string; price: number; was?: number; why?: string }
export interface Offers { personalized: boolean; reason: string; items: Item[] }
