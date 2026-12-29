/** Starts Consent Keeper and the demo shop on this computer, ready for phones on the same Wi-Fi. */
import { spawn } from 'node:child_process'
import { networkInterfaces } from 'node:os'

const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address
const host = process.env.DEMO_HOST ?? lan ?? 'localhost'
const keeper = `http://${host}:4000`, shop = `http://${host}:4100`
const env = { ...process.env, PUBLIC_URL: keeper, CONSENT_URL: keeper, SHOP_URL: shop }
const start = (file: string) => spawn(process.execPath, [file], { env, stdio: 'inherit' })

const children = [start('server/src/main.ts')]
const stop = () => { children.forEach((c) => c.kill()); process.exit() }
process.on('SIGINT', stop).on('SIGTERM', stop)
for (let i = 0; ; i++) {
  if (await fetch(`${keeper}/health`).then((r) => r.ok, () => false)) break
  if (i > 60) { console.error('The server did not start.'); stop() }
  await new Promise((r) => setTimeout(r, 500))
}
Object.assign(process.env, env)
const { seed, DEMO_PASSWORD } = await import('../server/src/seed.ts')
await seed()
children.push(start('demo/shop-server/src/main.ts'))
console.log(`
Ready. In each app, set the server address:
  Consent Keeper   ${keeper}
  Corner Shop      ${shop}

Demo accounts, all with the password ${DEMO_PASSWORD}
  meera@example.com   individual
  anita@example.com   organization administrator
  farah@example.com   auditor
`)
