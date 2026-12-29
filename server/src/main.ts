import { mkdirSync } from 'node:fs'
import nodemailer from 'nodemailer'
import { deliverAlerts } from './alerts.ts'
import { sweepExpired } from './consents.ts'
import type { Config, Ctx } from './context.ts'
import { loadSigner } from './crypto.ts'
import { openDb } from './db.ts'
import { Checkpoints } from './ledger.ts'
import { buildServer } from './server.ts'

const env = process.env, production = env.NODE_ENV === 'production'
const port = Number(env.PORT ?? 4000), dataDir = env.DATA_DIR ?? 'data'
const publicUrl = (env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/$/, '')
if (production) {
  const missing = ['DATABASE_URL', 'PUBLIC_URL', 'SIGNING_KEY_JWK', 'SMTP_URL'].filter((k) => !env[k])
  if (missing.length) throw new Error(`Set these before starting in production: ${missing.join(', ')}`)
  if (!publicUrl.startsWith('https://')) throw new Error('PUBLIC_URL must start with https:// in production')
}
mkdirSync(dataDir, { recursive: true })

const config: Config = {
  publicUrl, allowInsecureUrls: !production, webAppUrl: env.WEB_APP_URL, installUrl: env.INSTALL_URL, rateLimit: true,
  androidPackage: env.ANDROID_PACKAGE ?? 'org.consentkeeper.app', androidFingerprints: (env.ANDROID_CERT_SHA256 ?? '').split(',').filter(Boolean),
}
const signer = await loadSigner(publicUrl, { jwk: env.SIGNING_KEY_JWK, file: `${dataDir}/signing-key.json` })
const mailer = env.SMTP_URL ? nodemailer.createTransport(env.SMTP_URL) : null

let sending = false, again = false
const ctx: Ctx = {
  db: await openDb({ url: env.DATABASE_URL, dir: `${dataDir}/postgres` }),
  signer, config, now: () => new Date(), checkpoints: new Checkpoints(env.CHECKPOINT_DIR ?? `${dataDir}/checkpoints`, signer),
  async sendMail(m) {
    if (mailer) await mailer.sendMail({ from: env.MAIL_FROM ?? 'Consent Keeper <no-reply@localhost>', ...m })
    else console.log(`\n--- Development email to ${m.to}: ${m.subject}\n${m.text}\n---`)
  },
  kickAlerts() {
    if (sending) { again = true; return }
    sending = true
    deliverAlerts(ctx).catch((e) => console.error('alerts failed:', e.message)).finally(() => {
      sending = false
      if (again) { again = false; ctx.kickAlerts() }
    })
  },
}
const app = await buildServer(ctx, { log: true, trustProxy: env.TRUST_PROXY === '1' })

const background = (name: string, seconds: number, job: () => Promise<unknown> | void) =>
  setInterval(() => void Promise.resolve().then(job).catch((e) => app.log.error({ err: e.message }, `${name} failed`)), seconds * 1000)
const timers = [
  background('alerts', 5, () => ctx.kickAlerts()),
  background('expiry', 30, () => sweepExpired(ctx)),
  background('checkpoints', 3600, async () => {
    for (const { id } of (await ctx.db.query('SELECT id FROM orgs')).rows) await ctx.checkpoints.create(ctx.db, id, ctx.now())
  }),
]
for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.once(sig, async () => { timers.forEach(clearInterval); await app.close(); await ctx.db.close(); process.exit(0) })

await app.listen({ port, host: env.HOST ?? '0.0.0.0' })
