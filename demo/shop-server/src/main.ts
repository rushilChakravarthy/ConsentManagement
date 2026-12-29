import { readFileSync } from 'node:fs'
import { ConsentClient } from '@consent-keeper/sdk'
import { buildShop } from './shop.ts'

const env = process.env
// The credential comes from the environment, or from the file that `npm run seed` writes.
const cred = env.CONSENT_CLIENT_ID ? { clientId: env.CONSENT_CLIENT_ID, clientSecret: env.CONSENT_CLIENT_SECRET ?? '' }
  : JSON.parse(readFileSync(env.SHOP_CREDENTIAL_FILE ?? 'data/shop-credential.json', 'utf8'))
const consent = new ConsentClient({ baseUrl: env.CONSENT_URL ?? 'http://localhost:4000', ...cred })
const { app } = await buildShop({ consent, webAppUrl: env.SHOP_WEB_APP_URL, log: true })
await consent.testConnection().then((c) => app.log.info(`connected to Consent Keeper as ${c.app.name}`), (e) => app.log.warn(`Consent Keeper: ${e.message} Offers stay general until it answers.`))
await app.listen({ port: Number(env.SHOP_PORT ?? env.PORT ?? 4100), host: '0.0.0.0' })
