import { afterAll, beforeAll, expect, test } from 'vitest'
import { organization, person, platform, type Platform, URL_ } from '../../../server/test/helpers.ts'
import { ConsentClient } from '@consent-keeper/sdk'
import { buildShop, PURPOSE } from '../src/shop.ts'

let p: Platform, shop: Awaited<ReturnType<typeof buildShop>>
beforeAll(async () => {
  p = await platform()
  const o = await organization(p)
  o.purposes[PURPOSE] = await p.ok('POST', '/org/purposes', o.token, { code: PURPOSE, name: 'Offers', dataTypes: ['purchase_history'], recipients: [], retentionDays: 90, consentDays: 365 })
  await o.publish({ purposes: [PURPOSE] })
  shop = await buildShop({ consent: new ConsentClient({ baseUrl: URL_, ...o.cred, fetch: p.fetcher, now: () => p.clock.t }) })
}, 60_000)
afterAll(async () => { await shop.app.close(); await p.close() })
const call = async (method: string, url: string, token?: string, payload?: object) =>
  (await shop.app.inject({ method: method as any, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload ? { payload } : {}) })).json()
const visit = async () => (await call('POST', '/session')).token as string
async function choose(token: string, who: string, yes: boolean) {
  const { url } = await call('POST', '/consent/start', token), id = url.split('/').at(-1)
  const { noticeVersion } = await p.ok('POST', `/me/requests/${id}/open`, who)
  const { returnUrl } = await p.ok('POST', `/me/requests/${id}/answer`, who, { noticeVersion, language: 'en', choices: { [PURPOSE]: yes } })
  const q = new URL(returnUrl).searchParams
  return { requestId: q.get('request_id')!, state: q.get('state')!, code: q.get('code')! }
}

test('the full lifecycle: ask, allow, use, withdraw, stop', async () => {
  const who = await person(p), t = await visit()
  expect((await call('GET', '/offers', t)).personalized).toBe(false)
  expect((await call('POST', '/consent/finish', t, await choose(t, who, true))).choice).toBe('granted')
  expect((await call('GET', '/offers', t)).personalized).toBe(true)
  const [x] = await p.ok('GET', '/me/permissions', who)
  await p.ok('POST', `/me/permissions/${x.id}/withdraw`, who)
  p.clock.t += 60_000
  const reads = shop.usage.historyReads
  expect(await call('GET', '/offers', t)).toMatchObject({ personalized: false, reason: 'consent_withdrawn' })
  expect(shop.usage.historyReads).toBe(reads) // past purchases were not touched
})
test('saying no never blocks shopping', async () => {
  const t = await visit()
  expect((await call('POST', '/consent/finish', t, await choose(t, await person(p), false))).choice).toBe('declined')
  expect((await call('GET', '/offers', t)).personalized).toBe(false)
  expect((await call('POST', '/orders', t, { id: 'rice' })).ordered).toContain('rice')
  expect(await call('POST', '/consent/start', t)).toEqual({ answered: true, choice: 'declined' })
})
test('an answer from someone else’s visit is refused', async () => {
  const mine = await visit(), theirs = await visit()
  const answer = await choose(theirs, await person(p), true)
  await call('POST', '/consent/start', mine)
  expect((await call('POST', '/consent/finish', mine, answer)).error.code).toBe('state_mismatch')
})
