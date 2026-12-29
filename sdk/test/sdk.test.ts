import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { answer, organization, type Org, person, platform, type Platform, URL_ } from '../../server/test/helpers.ts'
import { ConsentClient } from '../src/index.ts'

let p: Platform, o: Org, who: string, subject: string, sdk: ConsentClient
const client = (cred = o.cred) => new ConsentClient({ baseUrl: URL_, ...cred, fetch: p.fetcher, now: () => p.clock.t })
const offers = () => ({ subject, purpose: 'offers', dataTypes: ['email'] })
const withdraw = async (person = who) => {
  const x = (await p.ok('GET', '/me/permissions', person)).find((c: any) => c.purpose.code === 'offers')
  await p.ok('POST', `/me/permissions/${x.id}/withdraw`, person)
}
beforeAll(async () => { p = await platform(); o = await organization(p) }, 60_000)
afterAll(() => p.close())
beforeEach(async () => {
  p.net.down = false
  who = await person(p)
  ;({ subject } = await answer(p, o, who, { offers: true, analytics: false }))
  sdk = client()
})

test('an allow is reused for up to 30 seconds, then asked again', async () => {
  expect(await sdk.check(offers())).toEqual({ allow: true, reason: 'consent_granted', cached: false })
  p.clock.t += 29_000
  expect((await sdk.check(offers())).cached).toBe(true)
  p.clock.t += 2_000
  expect((await sdk.check(offers())).cached).toBe(false)
})
test('withdrawal works within 60 seconds with every alert lost', async () => {
  await sdk.check(offers()) // saved just before the withdrawal
  await withdraw()
  let stoppedAfter = -1
  for (let s = 0; s <= 60; s++, p.clock.t += 1000) if (!(await sdk.check(offers())).allow) { stoppedAfter = s; break }
  expect(stoppedAfter).toBeGreaterThan(0)
  expect(stoppedAfter).toBeLessThanOrEqual(30)
})
test('a server clock 5 seconds away does not break or stretch the limit', async () => {
  for (const skew of [-5000, 5000]) {
    const off = new ConsentClient({ baseUrl: URL_, ...o.cred, fetch: p.fetcher, now: () => p.clock.t + skew })
    expect((await off.check(offers())).allow).toBe(true)
  }
  await withdraw()
  p.clock.t += 36_000
  expect((await sdk.check(offers())).allow).toBe(false)
})
test('an alert drops the saved answer at once', async () => {
  await p.alerts((async () => new Response()) as any) // clear alerts from setup
  await sdk.check(offers())
  await withdraw()
  const seen: string[] = []
  await p.alerts((async (_u: any, init: any) => { seen.push((await sdk.handleAlert(init.body)).state); return new Response() }) as any)
  expect(seen).toEqual(['withdrawn'])
  expect(await sdk.check(offers())).toMatchObject({ allow: false, reason: 'consent_withdrawn' })
})
test('a failed alert is sent again', async () => {
  await p.alerts((async () => new Response()) as any)
  await withdraw()
  let calls = 0
  const flaky = (async () => new Response(null, { status: ++calls === 1 ? 500 : 200 })) as any
  await p.alerts(flaky); await p.alerts(flaky)
  expect(calls).toBe(1) // waits before trying again
  p.clock.t += 2_000
  await p.alerts(flaky); await p.alerts(flaky)
  expect(calls).toBe(2)
})
test('forged alerts are refused', async () => {
  await expect(sdk.handleAlert('eyJhbGciOiJub25lIn0.e30.')).rejects.toMatchObject({ code: 'alert_invalid' })
})
test('when the platform is down, the saved answer lasts only until it expires, then it is a deny', async () => {
  await sdk.check(offers())
  p.net.down = true
  p.clock.t += 20_000
  expect((await sdk.check(offers())).allow).toBe(true)
  p.clock.t += 11_000
  expect(await sdk.check(offers())).toEqual({ allow: false, reason: 'platform_unreachable', cached: false })
})
test('a changed, expired or misdirected answer is refused', async () => {
  const other = await organization(p)
  const real = p.fetcher
  const swap = (change: (s: string) => string | Promise<string>) => (async (u: any, i: any) => {
    const r = await real(u, i)
    if (!String(u).endsWith('/v1/verify')) return r
    const b: any = await r.json()
    return new Response(JSON.stringify({ ...b, decision: await change(b.decision) }))
  }) as typeof fetch
  const ask = (f: typeof fetch) => new ConsentClient({ baseUrl: URL_, ...o.cred, fetch: f, now: () => p.clock.t }).check(offers())
  const denied = { allow: false, reason: 'answer_invalid' }
  expect(await ask(swap((s) => { const [h, b, g] = s.split('.'); return [h, b!.slice(0, -2) + 'AA', g].join('.') }))).toMatchObject(denied)
  expect(await ask(swap(() => p.ctx.signer.sign({ sub: subject, purpose: 'offers', data_types: ['email'], decision: 'allow' }, { audience: other.app.id, issuedAt: p.ctx.now(), expiresAt: new Date(p.clock.t + 30_000), type: 'consent-decision+jwt' })))).toMatchObject(denied)
  expect(await ask(swap(() => p.ctx.signer.sign({ sub: subject, purpose: 'offers', data_types: ['email'], decision: 'allow' }, { audience: o.app.id, issuedAt: new Date(p.clock.t - 60_000), expiresAt: new Date(p.clock.t - 30_000), type: 'consent-decision+jwt' })))).toMatchObject(denied)
})
test('the guard stops the protected code from running, in Express and Fastify style', async () => {
  const guard = sdk.guard({ purpose: 'offers', dataTypes: ['email'], subject: (r) => r.user })
  const run = async (user: string | null) => {
    const next = vi.fn(), res = { statusCode: 200, setHeader() {}, end: vi.fn() }
    await guard({ user }, res, next)
    return { ran: next.mock.calls.length, status: res.statusCode }
  }
  expect(await run(subject)).toEqual({ ran: 1, status: 200 })
  expect(await run(null)).toEqual({ ran: 0, status: 403 })
  await withdraw(); sdk.forget(subject)
  expect(await run(subject)).toEqual({ ran: 0, status: 403 })
  const send = vi.fn(), reply = { code: vi.fn(() => ({ send })) }
  await guard({ user: subject }, reply)
  expect(reply.code).toHaveBeenCalledWith(403)
})
test('someone who withdraws during a long job is skipped from then on', async () => {
  const second = await person(p), b = await answer(p, o, second, { offers: true })
  const reached: string[] = []
  const out = await sdk.runInBatches([{ subject }, { subject: b.subject }], { purpose: 'offers', dataTypes: ['email'], size: 1 }, async (batch) => {
    reached.push(...batch.map((x) => x.subject))
    await withdraw(second)
  })
  expect(reached).toEqual([subject])
  expect(out).toEqual({ done: 1, skipped: [{ subject: b.subject, reason: 'consent_withdrawn' }] })
})
