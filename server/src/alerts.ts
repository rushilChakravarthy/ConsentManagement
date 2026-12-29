import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import type { Sql } from './db.ts'
import { type Ctx, plus } from './context.ts'

export interface ChangeAlert { subject: string; purpose: string; state: string; changedAt: string }

/** Saved in the same transaction as the change, so a crash cannot lose it. */
export async function queueAlert(sql: Sql, appId: string, a: ChangeAlert, now: Date) {
  await sql.query(
    `INSERT INTO alerts (id, app_id, body, next_at) SELECT $1, id, $3, $4 FROM apps WHERE id = $2 AND webhook_url IS NOT NULL`,
    [crypto.randomUUID(), appId, JSON.stringify(a), now],
  )
}

const priv = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]] as const)
  priv.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) priv.addSubnet(net, bits, 'ipv6')

/** Keeps an organization from pointing alerts at machines inside our own network. */
async function assertPublic(url: string) {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '')
  for (const { address } of isIP(host) ? [{ address: host }] : await lookup(host, { all: true }))
    if (priv.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')) throw new Error('private address')
}

const RETRY_SECONDS = [2, 5, 15, 60, 300]
/** Alerts only make apps react sooner. The 60-second limit never depends on them. */
export async function deliverAlerts(ctx: Ctx, fetcher: typeof fetch = fetch) {
  const due = (await ctx.db.query(
    `SELECT a.*, p.webhook_url FROM alerts a JOIN apps p ON p.id = a.app_id
     WHERE a.delivered_at IS NULL AND a.attempts <= $2 AND a.next_at <= $1 ORDER BY a.next_at LIMIT 50`, [ctx.now(), RETRY_SECONDS.length],
  )).rows
  await Promise.all(due.map(async (a) => {
    try {
      if (!ctx.config.allowInsecureUrls) await assertPublic(a.webhook_url)
      const token = await ctx.signer.sign(a.body, { audience: a.app_id, issuedAt: ctx.now(), expiresAt: plus(ctx.now(), 60_000), type: 'consent-alert+jwt' })
      const res = await fetcher(a.webhook_url, {
        method: 'POST', headers: { 'content-type': 'application/jwt' }, body: token, redirect: 'error', signal: AbortSignal.timeout(3000),
      })
      if (!res.ok) throw new Error(`status ${res.status}`)
      await ctx.db.query('UPDATE alerts SET delivered_at = $2, attempts = attempts + 1 WHERE id = $1', [a.id, ctx.now()])
    } catch {
      const wait = RETRY_SECONDS[a.attempts] ?? 300
      await ctx.db.query('UPDATE alerts SET attempts = attempts + 1, next_at = $2 WHERE id = $1', [a.id, plus(ctx.now(), wait * 1000)])
    }
  }))
}
