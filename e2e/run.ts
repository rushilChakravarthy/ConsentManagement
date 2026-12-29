/**
 * Drives both apps, in their browser builds at phone size, against real servers.
 * First: npm run build:web. Then: npm run e2e. Set SHOTS to a folder to keep screenshots.
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import assert from 'node:assert/strict'
import { chromium, type Page, type Route } from 'playwright-core'

const root = join(import.meta.dirname, '..'), data = mkdtempSync(join(tmpdir(), 'ck-e2e-')), shots = process.env.SHOTS
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' }
const site = (app: string, port: number) => createServer((req, res) => {
  const dist = join(root, 'apps', app, 'dist'), path = join(dist, normalize(decodeURIComponent(new URL(req.url!, 'http://x').pathname)))
  const file = path.startsWith(dist) && extname(path) && existsSync(path) ? path : join(dist, 'index.html')
  res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream').end(readFileSync(file))
}).listen(port)
const env = { ...process.env, DATA_DIR: data, SHOP_CREDENTIAL_FILE: join(data, 'shop.json'), WEB_APP_URL: 'http://localhost:5001', SHOP_WEB_APP_URL: 'http://localhost:5002' }
const run = (file: string) => spawn(process.execPath, [join(root, file)], { env, stdio: ['ignore', process.env.VERBOSE ? 'inherit' : 'ignore', 'inherit'] })
const up = async (url: string) => { for (let i = 0; i < 80; i++) { if (await fetch(url).then((r) => r.ok, () => false)) return; await new Promise((r) => setTimeout(r, 250)) } throw new Error(`${url} did not start`) }

const sites = [site('keeper', 5001), site('shop', 5002)], servers = [run('server/src/main.ts')]
process.on('exit', () => servers.forEach((s) => s.kill()))
let browser
try {
  await up('http://localhost:4000/health')
  Object.assign(process.env, env)
  await (await import('../server/src/seed.ts')).seed()
  servers.push(run('demo/shop-server/src/main.ts'))
  await up('http://localhost:4100/health')
  browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  const phone = async (o = {}) => {
    const page = await (await browser!.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'en-IN', ...o })).newPage()
    page.setDefaultTimeout(10_000)
    page.on('pageerror', (e: Error) => { throw e })
    return page
  }
  const shot = async (p: Page, name: string, full = false) => { if (shots) { mkdirSync(shots, { recursive: true }); await p.waitForTimeout(350); await p.screenshot({ path: join(shots, `${name}.png`), fullPage: full }) } }
  // React Navigation keeps earlier screens in the page but hidden, so only visible elements count.
  const btn = (p: Page, name: string | RegExp) => p.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true }).first()
  const see = (p: Page, text: string | RegExp) => p.getByText(text).filter({ visible: true }).first().waitFor()
  const field = (p: Page, name: string) => p.getByLabel(name, { exact: true }).filter({ visible: true }).first()
  const signIn = async (p: Page, email: string) => { await field(p, 'Email').fill(email); await field(p, 'Password').fill('demo-password-1'); await btn(p, 'Sign in').click() }
  const step = (s: string) => console.log(`✓ ${s}`)

  // ---- Meera: ask, choose, use, withdraw, stop ----
  const p = await phone()
  await p.goto('http://localhost:5002')
  await see(p, 'Offers for everyone'); await shot(p, '01-shop-before')
  await btn(p, 'Personalize my offers').click()
  await see(p, 'Answer in Consent Keeper'); await p.getByText('Continue in this browser').click()
  await see(p, 'Sign in to answer this request.'); await shot(p, '02-sign-in')
  await signIn(p, 'meera@example.com')
  await see(p, 'Corner Shop wants to use your data')
  const toggle = () => p.getByRole('switch').filter({ visible: true }).first()
  assert.equal(await toggle().getAttribute('aria-checked'), 'false')
  await shot(p, '03-request', true)
  await p.getByRole('radio', { name: 'हिन्दी' }).filter({ visible: true }).click(); await see(p, 'आपके लिए ऑफ़र')
  await see(p, 'पिछली खरीदारी'); await toggle().click(); await shot(p, '04-request-hindi-allowed')
  await btn(p, 'चुनाव पक्का करें').click()
  await see(p, 'Offers for you'); await shot(p, '05-shop-personalized')
  step('Meera allowed one purpose and the shop shows personal offers')

  await p.goto('http://localhost:5001/permissions')
  await see(p, 'Allowed'); await shot(p, '06-permissions')
  let clicks = 0
  const count = async (name: string) => { clicks++; await btn(p, name).click() }
  await count('Withdraw'); await see(p, 'Stop Corner Shop from using this?'); await shot(p, '07-withdraw')
  await count('Yes, withdraw'); await see(p, 'Withdrawn. Corner Shop must stop within 60 seconds.')
  assert.equal(clicks, 2); await shot(p, '08-withdrawn')
  const started = Date.now()
  await p.goto('http://localhost:5002')
  await see(p, 'You withdrew this permission.'); await shot(p, '09-shop-stopped')
  assert.ok(Date.now() - started < 60_000)
  step(`Meera withdrew in 2 steps and the shop had stopped ${((Date.now() - started) / 1000).toFixed(1)} s later`)

  // ---- Allow again, then withdraw offline ----
  await p.goto('http://localhost:5001/permissions')
  await btn(p, 'Allow again').click(); await btn(p, 'Allow this').click(); await see(p, 'Allowed. You can withdraw any time.')
  await p.goto('http://localhost:5001/permissions'); await see(p, /Since/)
  await p.route('http://localhost:4000/**', (r: Route) => r.abort())
  await btn(p, 'Withdraw').click(); await btn(p, 'Yes, withdraw').click()
  await see(p, 'Waiting to withdraw'); await see(p, 'You are offline. Showing what this phone last saw.'); await shot(p, '10-offline')
  await p.unroute('http://localhost:4000/**')
  await p.getByText('Withdrawn', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15_000 })
  step('An offline withdrawal waited, then went through')
  await p.getByRole('tab', { name: /History/ }).click(); await see(p, 'Notice version 1'); await shot(p, '11-history')
  await p.getByRole('tab', { name: /Account/ }).click(); await see(p, 'Signed-in phones'); await shot(p, '12-account', true)
  await btn(p, 'Download my history').click(); await field(p, 'Password').fill('demo-password-1')
  const [file] = await Promise.all([p.waitForEvent('download'), btn(p, 'Save as JSON').click()])
  assert.equal(JSON.parse(readFileSync((await file.path())!, 'utf8')).decisions.length, 4)
  step('The exported history has all 4 decisions')

  // ---- Ravi: everything by keyboard ----
  const k = await phone({ hasTouch: false, isMobile: false, viewport: { width: 393, height: 852 } })
  await k.goto('http://localhost:5001/sign-up'); await field(k, 'Your name').fill('Ravi'); await field(k, 'Email').fill('ravi@example.com'); await field(k, 'Password').fill('demo-password-1'); await btn(k, 'Create account').click(); await see(k, 'No app has asked you yet')
  const tabTo = async (name: RegExp) => {
    for (let i = 0; i < 60; i++) {
      await k.keyboard.press('Tab')
      const at = await k.evaluate(() => { const e = document.activeElement as HTMLElement; return `${e.getAttribute('aria-label') ?? ''} ${e.innerText ?? ''}`.trim() })
      if (name.test(at)) return
    }
    throw new Error(`the keyboard never reached ${name}`)
  }
  await k.goto('http://localhost:5002'); await see(k, 'Offers for everyone')
  await tabTo(/^Personalize/); await k.keyboard.press('Enter'); await see(k, 'Answer in Consent Keeper'); await tabTo(/^Continue/); await k.keyboard.press('Enter')
  await see(k, 'Corner Shop wants to use your data')
  await tabTo(/^Allow: Personalized/); await k.keyboard.press('Space'); assert.equal(await k.getByRole('switch').filter({ visible: true }).first().getAttribute('aria-checked'), 'true')
  await tabTo(/^Confirm choices/); await shot(k, '13-keyboard'); await k.keyboard.press('Enter'); await see(k, 'Offers for you')
  await k.goto('http://localhost:5001/permissions'); await see(k, /Since/)
  await tabTo(/^Withdraw$/); await k.keyboard.press('Enter'); await see(k, 'Yes, withdraw'); await k.waitForTimeout(200); assert.match(await k.evaluate(() => (document.activeElement as HTMLElement).innerText), /^Yes, withdraw/); await k.keyboard.press('Enter'); await see(k, 'Withdrawn. Corner Shop')
  step('Ravi reviewed, allowed and withdrew with the keyboard alone')

  // ---- Anita: change a purpose, publish a wider notice ----
  const a = await phone()
  await a.goto('http://localhost:5001'); await see(a, 'For my organization'); await a.getByRole('radio', { name: 'For my organization' }).click(); await signIn(a, 'anita@example.com')
  await see(a, 'Corner Shop Ltd'); await shot(a, '14-org-apps')
  await btn(a, /^Corner Shop/).click(); await see(a, 'Credentials'); await shot(a, '15-org-app', true)
  await a.getByText('Privacy notice').filter({ visible: true }).last().click(); await see(a, 'Plain-language checklist'); await shot(a, '16-notice', true)
  await a.goto('http://localhost:5001/purposes'); await btn(a, /^Personalized offers/).click(); await see(a, 'Data it uses')
  await a.getByRole('checkbox', { name: 'Location' }).click(); await btn(a, 'Save changes').click(); await see(a, /Past purchases, Location/)
  await a.goto('http://localhost:5001/apps'); await btn(a, /^Corner Shop/).click(); await a.getByText('Privacy notice').filter({ visible: true }).last().click()
  await see(a, 'What is new')
  for (const l of ['Sentences are short', 'No legal or technical words', 'It says what data is used, and why', 'It says how to withdraw', 'Every language says the same thing']) await a.getByRole('checkbox', { name: l }).click()
  await btn(a, 'Publish').click(); await see(a, /Version 2 is published/)
  step('Anita widened a purpose and version 2 was marked as wider use')
  await a.goto('http://localhost:5001/records'); await see(a, /records/); await shot(a, '17-records'); await btn(a, /^Personalized offers, Corner Shop/).click(); await see(a, 'What the person saw'); await shot(a, '18-evidence', true)

  // ---- Farah: check the history ----
  const f = await phone({ colorScheme: 'dark' })
  await f.goto('http://localhost:5001'); await f.getByRole('radio', { name: 'For my organization' }).click(); await signIn(f, 'farah@example.com'); await see(f, 'Corner Shop Ltd')
  await f.getByRole('tab', { name: /History/ }).click(); await btn(f, 'Save a signed checkpoint').click(); await see(f, /Checkpoint saved/); await btn(f, 'Check the history').click(); await see(f, /entries are intact/); await shot(f, '19-auditor-dark')
  step('Farah checked the history and it is intact')
  console.log('\nEvery journey passed.')
} catch (e) {
  if (shots && browser) for (const [i, pg] of browser.contexts().flatMap((c) => c.pages()).entries()) await pg.screenshot({ path: join(shots, `failed-${i}.png`) }).catch(() => {})
  throw e
} finally {
  await browser?.close(); servers.forEach((s) => s.kill()); sites.forEach((s) => s.close())
}
