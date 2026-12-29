import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { decodeJwt } from 'jose'
import { accessToken, answer, CHECKED, organization, type Org, PASSWORD, person, platform, type Platform, uniq, verify } from './helpers.ts'
import { sweepExpired } from '../src/consents.ts'

let p: Platform, shop: Org
beforeAll(async () => { p = await platform(); shop = await organization(p) }, 60_000)
afterAll(() => p.close())
const MIN = 60_000

describe('accounts', () => {
  test('organization names are unique, whatever the case', async () => {
    const r = await p.call('POST', '/auth/organization/sign-up', null, { organization: shop.name.toUpperCase(), email: 'x@example.test', password: PASSWORD })
    expect([r.status, r.data.error.code]).toEqual([409, 'organization_taken'])
  })
  test('sign-in locks after 5 wrong tries and opens again after 15 minutes', async () => {
    const email = `lock${uniq()}@example.test`
    await p.ok('POST', '/auth/person/sign-up', null, { email, name: 'A', password: PASSWORD })
    const go = (password: string) => p.call('POST', '/auth/sign-in', null, { as: 'person', email, password })
    for (let i = 0; i < 5; i++) expect((await go('wrong')).status).toBe(401)
    expect((await go(PASSWORD)).data.error.code).toBe('locked')
    p.clock.t += 15 * MIN + 1
    expect((await go(PASSWORD)).status).toBe(200)
  })
  test('a reset link works once, ends in 15 minutes and signs out every phone', async () => {
    const email = `reset${uniq()}@example.test`
    const { token: old } = await p.ok('POST', '/auth/person/sign-up', null, { email, name: 'A', password: PASSWORD })
    const link = async () => { await p.ok('POST', '/auth/forgot', null, { email }); return new URL(p.mails.at(-1)!.text.match(/http\S+/)![0]).searchParams.get('token') }
    const late = await link()
    p.clock.t += 15 * MIN + 1
    expect((await p.call('POST', '/auth/reset', null, { token: late, password: 'another password' })).data.error.code).toBe('link_invalid')
    const token = await link()
    expect((await p.call('POST', '/auth/reset', null, { token, password: 'another password' })).status).toBe(204)
    expect((await p.call('POST', '/auth/reset', null, { token, password: 'third password!' })).status).toBe(400)
    expect((await p.call('GET', '/me', old)).status).toBe(401)
    const before = p.mails.length
    expect((await p.call('POST', '/auth/forgot', null, { email: 'nobody@example.test' })).status).toBe(202)
    expect(p.mails.length).toBe(before)
  })
  test('a lost phone can be signed out and is refused on its next request', async () => {
    const email = `phones${uniq()}@example.test`
    const { token: lost } = await p.ok('POST', '/auth/person/sign-up', null, { email, name: 'A', password: PASSWORD, device: 'Old phone' })
    const { token: here } = await p.ok('POST', '/auth/sign-in', null, { as: 'person', email, password: PASSWORD, device: 'New phone' })
    const phones = await p.ok('GET', '/me/sessions', here)
    await p.ok('DELETE', `/me/sessions/${phones.find((x: any) => x.device === 'Old phone').id}`, here)
    expect((await p.call('GET', '/me', lost)).status).toBe(401)
    expect((await p.call('GET', '/me', here)).status).toBe(200)
  })
})

describe('setting up an app', () => {
  test('return links must be https', async () =>
    expect((await p.call('POST', '/org/apps', shop.token, { name: 'Bad', returnUrl: 'http://shop.test' })).data.error.code).toBe('invalid_url'))
  test('the secret is shown once and only its hash is stored', async () => {
    expect(JSON.stringify(await p.ok('GET', `/org/apps/${shop.app.id}`, shop.token))).not.toContain(shop.cred.clientSecret)
    const stored = await p.ctx.db.query('SELECT * FROM credentials')
    expect(JSON.stringify(stored.rows)).not.toContain(shop.cred.clientSecret)
  })
  test('a purpose needs at least one data type', async () =>
    expect((await p.call('POST', '/org/purposes', shop.token, { code: 'empty', name: 'e', dataTypes: [], recipients: [], retentionDays: 1, consentDays: 1 })).status).toBe(400))
  test('a wrong credential gets a code that names the problem, without the secret', async () => {
    const r = await p.call('POST', '/oauth/token', null, { grant_type: 'client_credentials', client_id: shop.cred.clientId, client_secret: 'wrong-secret' })
    expect(r.data.error.code).toBe('invalid_client')
    expect(JSON.stringify(r.data)).not.toContain('wrong-secret')
    expect((await p.ok('GET', '/v1/connection', await accessToken(p, shop.cred))).purposes).toEqual(['offers', 'analytics'])
  })
  test('revoking a credential stops tokens that were already issued', async () => {
    const o = await organization(p), at = await accessToken(p, o.cred)
    await p.ok('POST', `/org/credentials/${o.cred.clientId}/revoke`, o.token)
    expect((await p.call('GET', '/v1/connection', at)).data.error.code).toBe('credential_revoked')
  })
  test('a replaced credential works until the overlap ends', async () => {
    const o = await organization(p), next = await p.ok('POST', `/org/apps/${o.app.id}/credentials`, o.token, { overlapHours: 1 })
    await accessToken(p, o.cred)
    p.clock.t += 61 * MIN
    expect((await p.call('POST', '/oauth/token', null, { grant_type: 'client_credentials', client_id: o.cred.clientId, client_secret: o.cred.clientSecret })).data.error.code).toBe('credential_ended')
    await accessToken(p, next)
  })
  test('auditors can read but not change anything', async () => {
    const email = `aud${uniq()}@example.test`
    await p.ok('POST', '/org/members', shop.token, { email, password: PASSWORD, role: 'auditor' })
    const { token } = await p.ok('POST', '/auth/sign-in', null, { as: 'organization', email, password: PASSWORD })
    expect((await p.call('POST', '/org/history/verify', token)).data.ok).toBe(true)
    expect((await p.call('POST', `/org/apps/${shop.app.id}/suspend`, token)).data.error.code).toBe('admin_only')
  })
})

describe('notices', () => {
  test('publishing makes a new version and never changes the old one', async () => {
    const o = await organization(p), url = `/org/apps/${o.app.id}/notice`
    const [v1] = (await p.ok('GET', url, o.token)).versions
    const before = await p.ok('GET', `/org/notices/${v1.id}`, o.token)
    expect((await o.publish({ title: 'New title' })).version).toBe(2)
    expect(await p.ok('GET', `/org/notices/${v1.id}`, o.token)).toEqual(before)
    await expect(p.ctx.db.query(`UPDATE notice_versions SET version = 9`)).rejects.toThrow(/permission denied/)
  })
  test('publishing is blocked with a missing language or an unchecked list', async () => {
    const o = await organization(p), url = `/org/apps/${o.app.id}/notice`
    await p.ok('PUT', url, o.token, { languages: ['en'], title: { en: 'x' }, body: { en: 'x' }, purposes: [], checklist: CHECKED })
    expect((await p.call('POST', `${url}/publish`, o.token)).status).toBe(422)
    await o.publish({ title: 'Fine' })
    expect((await p.ok('GET', url, o.token)).checklist).toEqual({}) // must be confirmed again
  })
})

describe('asking and answering', () => {
  test('each purpose is answered on its own', async () => {
    const who = await person(p), { at, subject, result } = await answer(p, shop, who, { offers: true, analytics: false })
    expect(result.purposes).toEqual({ offers: 'granted', analytics: 'declined' })
    expect((await verify(p, at, subject)).allow).toBe(true)
    expect(await verify(p, at, subject, 'analytics', ['app_usage'])).toMatchObject({ allow: false, reason: 'consent_declined' })
    expect(await verify(p, at, subject, 'offers', ['email', 'location'])).toMatchObject({ allow: false, reason: 'data_not_covered' })
  })
  test('the answer names the app, person, purpose, data and expiry, and hides the account', async () => {
    const who = await person(p), { at, subject } = await answer(p, shop, who, { offers: true })
    const { decision } = await verify(p, at, subject), d = decodeJwt(decision)
    expect(d).toMatchObject({ aud: shop.app.id, sub: subject, purpose: 'offers', data_types: ['email'], decision: 'allow', notice_version: 1 })
    expect(d.exp! - d.iat!).toBe(30)
    expect(decision + subject).not.toContain('@')
  })
  test('a request works once', async () => {
    const who = await person(p), a = await answer(p, shop, who, { offers: true })
    expect((await p.call('POST', `/me/requests/${a.requestId}/open`, who)).data.error.code).toBe('request_used')
    expect((await p.call('POST', `/v1/consent-requests/${a.requestId}/result`, a.at, { code: a.code })).data.error.code).toBe('code_invalid')
  })
  test('a request ends after 10 minutes and counts as no choice', async () => {
    const who = await person(p), at = await accessToken(p, shop.cred)
    const r = await p.ok('POST', '/v1/consent-requests', at, { purposes: ['offers'], state: 'state-1234' })
    p.clock.t += 10 * MIN
    expect((await p.call('POST', `/me/requests/${r.id}/open`, who)).data.error.code).toBe('request_expired')
    expect((await p.ok('GET', `/v1/consent-requests/${r.id}`, await accessToken(p, shop.cred))).status).toBe('no_choice')
  })
  test('leaving grants nothing and tells the app', async () => {
    const who = await person(p), at = await accessToken(p, shop.cred)
    const r = await p.ok('POST', '/v1/consent-requests', at, { purposes: ['offers'], state: 'state-1234' })
    await p.ok('POST', `/me/requests/${r.id}/open`, who)
    const { returnUrl } = await p.ok('POST', `/me/requests/${r.id}/leave`, who)
    expect(returnUrl).toBe(`https://shop.test/return?request_id=${r.id}&state=state-1234&status=no_choice`)
    expect(await p.ok('GET', '/me/permissions', who)).toEqual([])
  })
  test('nobody else can answer a request that someone opened', async () => {
    const [a, b] = [await person(p), await person(p)], at = await accessToken(p, shop.cred)
    const r = await p.ok('POST', '/v1/consent-requests', at, { purposes: ['offers'], state: 'state-1234' })
    await p.ok('POST', `/me/requests/${r.id}/open`, a)
    expect((await p.call('POST', `/me/requests/${r.id}/open`, b)).status).toBe(404)
  })
  test('a missing choice is refused, never guessed', async () => {
    const who = await person(p), at = await accessToken(p, shop.cred)
    const r = await p.ok('POST', '/v1/consent-requests', at, { purposes: ['offers', 'analytics'], state: 'state-1234' })
    await p.ok('POST', `/me/requests/${r.id}/open`, who)
    expect((await p.call('POST', `/me/requests/${r.id}/answer`, who, { noticeVersion: 1, language: 'en', choices: { offers: true } })).data.error.code).toBe('choices_incomplete')
  })
  test('the same question is not asked twice, even after a "no"', async () => {
    const who = await person(p), { at, subject } = await answer(p, shop, who, { offers: false })
    expect(await p.ok('POST', '/v1/consent-requests', at, { purposes: ['offers'], state: 'state-1234', subject })).toEqual({ status: 'answered', subject, purposes: { offers: 'declined' } })
    const r = await p.ok('POST', '/v1/consent-requests', at, { purposes: ['offers'], state: 'state-1234' })
    expect((await p.ok('POST', `/me/requests/${r.id}/open`, who)).answered).toBe(true)
  })
})

describe('managing consent', () => {
  test('withdrawing one purpose stops it at once and leaves the others', async () => {
    const who = await person(p), { at, subject } = await answer(p, shop, who, { offers: true, analytics: true })
    const offers = (await p.ok('GET', '/me/permissions', who)).find((x: any) => x.purpose.code === 'offers')
    expect((await p.ok('POST', `/me/permissions/${offers.id}/withdraw`, who)).state).toBe('withdrawn')
    expect((await verify(p, at, subject)).reason).toBe('consent_withdrawn')
    expect((await verify(p, at, subject, 'analytics', ['app_usage'])).allow).toBe(true)
    await p.ok('POST', `/me/permissions/${offers.id}/withdraw`, who) // twice is safe
    expect((await p.ok('GET', '/me/history', who)).filter((h: any) => h.decision === 'withdrawn')).toHaveLength(1)
    await p.ok('POST', `/me/permissions/${offers.id}/grant`, who, { noticeVersion: 1, language: 'hi' })
    expect((await verify(p, at, subject)).allow).toBe(true)
  })
  test('withdraw all stops one app and leaves other apps', async () => {
    const who = await person(p), other = await organization(p)
    const a = await answer(p, shop, who, { offers: true, analytics: true }), b = await answer(p, other, who, { offers: true })
    expect((await p.ok('POST', `/me/apps/${shop.app.id}/withdraw-all`, who)).withdrawn).toBe(2)
    expect((await verify(p, a.at, a.subject)).allow).toBe(false)
    expect((await verify(p, b.at, b.subject)).allow).toBe(true)
  })
  test('nobody can see or change another person’s consent', async () => {
    const [a, b] = [await person(p), await person(p)]
    await answer(p, shop, a, { offers: true })
    const [mine] = await p.ok('GET', '/me/permissions', a)
    expect(await p.ok('GET', '/me/permissions', b)).toEqual([])
    expect((await p.call('POST', `/me/permissions/${mine.id}/withdraw`, b)).status).toBe(404)
  })
  test('consent ends on its date, by server time', async () => {
    const o = await organization(p), start = p.clock.t
    await o.editPurpose('offers', { consentDays: 1 })
    await o.publish()
    const who = await person(p), { subject } = await answer(p, o, who, { offers: true })
    p.clock.t += 24 * 60 * MIN - 10_000
    const near = await verify(p, await accessToken(p, o.cred), subject)
    expect(near.allow).toBe(true)
    expect(Date.parse(near.expiresAt) - p.clock.t).toBe(10_000) // the answer cannot outlive the consent
    p.clock.t += 10_000
    expect((await verify(p, await accessToken(p, o.cred), subject)).reason).toBe('consent_expired')
    await sweepExpired(p.ctx)
    expect((await p.ok('GET', '/me/history', who))[0].decision).toBe('expired')
    p.clock.t = start // the shared administrator session lasts 12 hours
  })
  test('a wider notice needs a new yes; a wording fix does not', async () => {
    const o = await organization(p), who = await person(p), { at, subject } = await answer(p, o, who, { offers: true, analytics: true })
    await o.publish({ title: 'Clearer words' })
    expect((await verify(p, at, subject)).allow).toBe(true)
    await o.editPurpose('offers', { dataTypes: ['purchase_history', 'email', 'location'] })
    expect((await o.publish()).widerUse).toEqual([{ purpose: 'offers', kind: 'new_data', items: ['location'] }])
    expect((await verify(p, at, subject)).reason).toBe('renewal_required')
    expect((await verify(p, at, subject, 'analytics', ['app_usage'])).allow).toBe(true)
    const r = await p.ok('POST', '/v1/consent-requests', at, { purposes: ['offers', 'analytics'], state: 'state-1234' })
    const open = await p.ok('POST', `/me/requests/${r.id}/open`, who)
    expect(open.purposes.map((x: any) => [x.code, x.changes.length])).toEqual([['offers', 1]])
    await p.ok('POST', `/me/requests/${r.id}/answer`, who, { noticeVersion: 3, language: 'en', choices: { offers: true } })
    expect((await verify(p, at, subject, 'offers', ['location'])).allow).toBe(true)
  })
  test('export asks for the password and holds only my decisions', async () => {
    const who = await person(p)
    await answer(p, shop, who, { offers: true })
    expect((await p.call('GET', '/me/export', who)).data.error.code).toBe('confirm_password')
    await p.ok('POST', '/me/confirm-password', who, { password: PASSWORD })
    expect((await p.ok('GET', '/me/export', who)).decisions).toHaveLength(1)
    expect((await p.ok('GET', '/me/export?format=csv', who)).split('\r\n')).toHaveLength(2)
  })
  test('deleting an account withdraws everything, removes the identity and keeps the history valid', async () => {
    const who = await person(p), { at, subject } = await answer(p, shop, who, { offers: true })
    await p.ok('POST', '/me/confirm-password', who, { password: PASSWORD })
    const { email } = await p.ok('GET', '/me', who)
    await p.ok('DELETE', '/me', who)
    expect((await verify(p, at, subject)).allow).toBe(false)
    expect((await p.ctx.db.query('SELECT 1 FROM people WHERE email = $1', [email])).rows).toEqual([])
    expect((await p.ctx.db.query('SELECT person_id FROM subjects WHERE id = $1', [subject])).rows).toEqual([{ person_id: null }])
    expect((await p.ok('POST', '/org/history/verify', shop.token)).ok).toBe(true)
  })
})

describe('keeping apps and organizations apart', () => {
  test('a person has a different id in each app, and one app cannot use another’s consent', async () => {
    const who = await person(p), health = await organization(p)
    const a = await answer(p, shop, who, { offers: true }), b = await answer(p, health, who, { offers: false })
    expect(a.subject).not.toBe(b.subject)
    expect((await verify(p, b.at, a.subject)).reason).toBe('no_consent')
    expect((await verify(p, b.at, b.subject)).reason).toBe('consent_declined')
  })
  test('another organization’s records look exactly like missing ones', async () => {
    const other = await organization(p)
    await answer(p, shop, await person(p), { offers: true })
    const [record] = (await p.ok('GET', '/org/records', shop.token)).records
    const missing = await p.call('GET', `/org/records/${crypto.randomUUID()}`, other.token)
    for (const path of [`/org/records/${record.id}`]) expect(await p.call('GET', path, other.token)).toEqual(missing)
    expect((await p.call('GET', `/org/apps/${shop.app.id}`, other.token)).status).toBe(404)
    expect((await p.call('POST', `/org/purposes/${shop.purposes.offers.id}/retire`, other.token)).status).toBe(404)
    expect((await p.call('POST', `/org/credentials/${shop.cred.clientId}/revoke`, other.token)).status).toBe(404)
    expect((await p.ok('GET', '/org/records', other.token)).records).toEqual([])
  })
  test('records can be filtered and show an id, never an email', async () => {
    const o = await organization(p)
    const { subject } = await answer(p, o, await person(p), { offers: true, analytics: false })
    const { records } = await p.ok('GET', '/org/records?state=granted&purpose=offers', o.token)
    expect(records.map((r: any) => r.person)).toEqual([subject])
    const all = JSON.stringify([await p.ok('GET', `/org/records/${records[0].id}`, o.token), await p.ok('GET', '/org/history', o.token)])
    expect(all).not.toContain('@')
    expect(all).not.toContain('cks_')
  })
  test('suspending an app or retiring a purpose denies every new check', async () => {
    const o = await organization(p), { at, subject } = await answer(p, o, await person(p), { offers: true, analytics: true })
    await p.ok('POST', `/org/apps/${o.app.id}/suspend`, o.token)
    expect((await verify(p, at, subject)).reason).toBe('app_suspended')
    await p.ok('POST', `/org/apps/${o.app.id}/resume`, o.token)
    expect((await verify(p, at, subject)).allow).toBe(true)
    await p.ok('POST', `/org/purposes/${o.purposes.offers.id}/retire`, o.token)
    expect((await verify(p, at, subject)).reason).toBe('purpose_retired')
  })
})
