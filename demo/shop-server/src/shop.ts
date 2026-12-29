import { randomBytes } from 'node:crypto'
import Fastify, { type FastifyRequest } from 'fastify'
import cors from '@fastify/cors'
import { type ConsentClient, ConsentError } from '@consent-keeper/sdk'

export const PURPOSE = 'personalized_offers', DATA = ['purchase_history']
interface Item { id: string; name: string; price: number; kind: string }
const ITEMS: Item[] = [
  { id: 'rice', name: 'Basmati rice, 5 kg', price: 640, kind: 'pantry' }, { id: 'tea', name: 'Assam tea, 500 g', price: 285, kind: 'drinks' }, { id: 'soap', name: 'Neem soap, pack of 4', price: 160, kind: 'home' },
  { id: 'coffee', name: 'Filter coffee, 500 g', price: 390, kind: 'drinks' }, { id: 'mango', name: 'Mango pickle, 300 g', price: 145, kind: 'pantry' }, { id: 'lamp', name: 'Brass lamp', price: 720, kind: 'home' },
]
interface Shopper { subject: string | null; history: string[]; pending: { requestId: string; state: string } | null }

/** The demo shop's own server. It holds the credential and asks before it reads anyone's past purchases. */
export async function buildShop(o: { consent: ConsentClient; webAppUrl?: string | undefined; log?: boolean }) {
  const app = Fastify({ logger: o.log ? { serializers: { req: (r) => ({ method: r.method, path: r.url.split('?')[0] }) } } : false })
  await app.register(cors, { origin: true })
  app.addContentTypeParser('application/jwt', { parseAs: 'string' }, (_r, b, done) => done(null, b))
  const shoppers = new Map<string, Shopper>()
  /** For the demonstration and tests: how many times past purchases were really read. */
  const usage = { historyReads: 0 }
  const shopper = (req: FastifyRequest) => {
    const s = shoppers.get(/^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '')
    if (!s) throw Object.assign(new Error('Open the shop again.'), { statusCode: 401 })
    return s
  }
  const pastPurchases = (s: Shopper) => { usage.historyReads++; return s.history }

  app.setErrorHandler((e: any, _req, reply) => {
    const status = e instanceof ConsentError ? (e.status >= 400 && e.status < 500 ? 400 : 503) : e.statusCode ?? 500
    return reply.code(status).send({ error: { code: e.code ?? 'error', message: status === 500 ? 'Something went wrong.' : e.message } })
  })
  app.get('/health', async () => ({ ok: true }))

  app.post('/session', async () => {
    const token = randomBytes(24).toString('base64url')
    shoppers.set(token, { subject: null, history: ['coffee', 'tea'], pending: null }) // made-up purchases
    return { token }
  })

  app.get('/offers', async (req) => {
    const s = shopper(req), general = ITEMS.slice(0, 4)
    if (!s.subject) return { personalized: false, reason: 'no_consent', items: general }
    // Nothing about the person is read before this answer.
    const a = await o.consent.check({ subject: s.subject, purpose: PURPOSE, dataTypes: DATA })
    if (!a.allow) return { personalized: false, reason: a.reason, items: general }
    const past = pastPurchases(s), kinds = new Set(ITEMS.filter((i) => past.includes(i.id)).map((i) => i.kind))
    const mine = ITEMS.filter((i) => kinds.has(i.kind)).map((i) => ({ ...i, price: Math.round(i.price * 0.85), was: i.price, why: past.includes(i.id) ? 'You bought this before' : 'Like things you bought' }))
    return { personalized: true, reason: a.reason, items: [...mine, ...ITEMS.filter((i) => !kinds.has(i.kind)).slice(0, 2)] }
  })
  app.post<{ Body: { id?: string } }>('/orders', async (req, reply) => {
    const s = shopper(req), item = ITEMS.find((i) => i.id === req.body?.id)
    if (!item) return reply.code(404).send({ error: { code: 'not_found', message: 'We do not have that item.' } })
    s.history.push(item.id) // needed to deliver the order, so it does not depend on this consent
    return { ordered: item.name }
  })

  app.post('/consent/start', async (req) => {
    const s = shopper(req), state = randomBytes(24).toString('base64url')
    const r = await o.consent.requestConsent({ purposes: [PURPOSE], state, ...(s.subject ? { subject: s.subject } : {}) })
    if (r.status === 'answered') return { answered: true, choice: r.purposes[PURPOSE] }
    s.pending = { requestId: r.id, state }
    return { answered: false, url: r.url }
  })
  /** The shop app sends back what the return link carried. The state must be the one this shopper started with. */
  app.post<{ Body: { requestId?: string; state?: string; code?: string } }>('/consent/finish', async (req, reply) => {
    const s = shopper(req), b = req.body ?? {}
    if (!s.pending || b.requestId !== s.pending.requestId || b.state !== s.pending.state)
      return reply.code(400).send({ error: { code: 'state_mismatch', message: 'This answer does not belong to your visit. Start again.' } })
    const { requestId } = s.pending
    s.pending = null
    if (!b.code) return { choice: 'no_choice' }
    const r = await o.consent.getResult(requestId, b.code)
    s.subject = r.subject
    return { choice: r.purposes[PURPOSE] }
  })
  app.post<{ Body: string }>('/alerts', async (req, reply) => {
    await o.consent.handleAlert(String(req.body))
    return reply.code(204).send()
  })

  /** Where people land after choosing if the phone did not open the shop app by itself. */
  app.get('/return', async (req, reply) => {
    const q = new URLSearchParams(req.query as Record<string, string>).toString()
    const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), nonce = randomBytes(16).toString('base64')
    const target = o.webAppUrl ? `${o.webAppUrl}/return?${q}` : `consentshop://return?${q}`
    return reply.type('text/html').header('content-security-policy', `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'`).header('referrer-policy', 'no-referrer').header('cache-control', 'no-store')
      .send(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Corner Shop</title><body style="font:18px/1.5 system-ui;padding:12vh 1.5rem;text-align:center;background:#fbf4f7;color:#3a0f24"><h1>Back to Corner Shop</h1><p><a id="go" style="display:inline-block;padding:.9rem 1.6rem;border-radius:.7rem;background:#7a1f4b;color:#fff;text-decoration:none;font-weight:600" href="${esc(target)}">Open Corner Shop</a></p><script nonce="${nonce}">location.replace(document.getElementById('go').href)</script></body></html>`)
  })
  app.get('/.well-known/assetlinks.json', async () => (process.env.SHOP_ANDROID_CERT_SHA256 ? [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: 'org.consentkeeper.shop', sha256_cert_fingerprints: process.env.SHOP_ANDROID_CERT_SHA256.split(',') },
  }] : []))
  return { app, usage }
}
