/** Fills a development server with a demo organization, app, notice and people. All data is made up. */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const base = process.env.CONSENT_URL ?? 'http://localhost:4000', shop = process.env.SHOP_URL ?? 'http://localhost:4100'
const file = process.env.SHOP_CREDENTIAL_FILE ?? 'data/shop-credential.json'
export const DEMO_PASSWORD = 'demo-password-1'

async function call(method: string, path: string, token?: string, body?: unknown) {
  const r = await fetch(base + path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const data: any = await r.json().catch(() => null)
  if (!r.ok) throw Object.assign(new Error(`${path}: ${data?.error?.message}`), { code: data?.error?.code })
  return data
}

export async function seed() {
  if (existsSync(file)) return false
  const { token } = await call('POST', '/auth/organization/sign-up', undefined, { organization: 'Corner Shop Ltd', email: 'anita@example.com', password: DEMO_PASSWORD })
  await call('POST', '/org/members', token, { email: 'farah@example.com', password: DEMO_PASSWORD, role: 'auditor' })
  await call('POST', '/auth/person/sign-up', undefined, { name: 'Meera', email: 'meera@example.com', password: DEMO_PASSWORD })
  const app = await call('POST', '/org/apps', token, { name: 'Corner Shop', returnUrl: `${shop}/return`, alertUrl: `${shop}/alerts` })
  const offers = await call('POST', '/org/purposes', token, { code: 'personalized_offers', name: 'Personalized offers', dataTypes: ['purchase_history'], recipients: ['Corner Shop Ltd'], retentionDays: 90, consentDays: 365 })
  const analytics = await call('POST', '/org/purposes', token, { code: 'app_improvement', name: 'App improvement', dataTypes: ['app_usage'], recipients: ['Corner Shop Ltd'], retentionDays: 30, consentDays: 180 })
  await call('PUT', `/org/apps/${app.id}/notice`, token, {
    languages: ['en', 'hi'],
    title: { en: 'How Corner Shop uses your data', hi: 'Corner Shop आपका डेटा कैसे इस्तेमाल करता है' },
    body: {
      en: 'You can shop without saying yes to any of this. You can withdraw any time in Consent Keeper, and we stop within 60 seconds.',
      hi: 'आप इनमें से किसी के लिए हाँ कहे बिना भी खरीदारी कर सकते हैं। आप Consent Keeper में कभी भी अनुमति वापस ले सकते हैं, और हम 60 सेकंड में रुक जाएँगे।',
    },
    purposes: [
      { id: offers.id, title: { en: 'Personalized offers', hi: 'आपके लिए ऑफ़र' }, description: { en: 'We look at what you bought before, to show you offers you may like.', hi: 'हम देखते हैं कि आपने पहले क्या खरीदा, ताकि आपकी पसंद के ऑफ़र दिखा सकें।' } },
      { id: analytics.id, title: { en: 'App improvement', hi: 'ऐप में सुधार' }, description: { en: 'We look at how you use the app, to fix what does not work well.', hi: 'हम देखते हैं कि आप ऐप कैसे इस्तेमाल करते हैं, ताकि जो ठीक से काम नहीं करता उसे सुधार सकें।' } },
    ],
    checklist: { short_sentences: true, no_jargon: true, says_what_and_why: true, says_how_to_withdraw: true, same_meaning: true },
  })
  await call('POST', `/org/apps/${app.id}/notice/publish`, token)
  const cred = await call('POST', `/org/apps/${app.id}/credentials`, token, {})
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(cred), { mode: 0o600 })
  return true
}

if (process.argv[1] === import.meta.filename) console.log((await seed()) ? 'Demo data added.' : 'Demo data is already there.')
