import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Row, Sql } from './db.ts'
import { canonical, sha256, type Signer } from './crypto.ts'

/**
 * Integrity model: each organization has one hash chain. An entry's hash covers its
 * content and the hash before it, so an edit, a removal from the middle or a reorder
 * breaks the chain. Removing entries from the END keeps a valid chain, so signed
 * checkpoints are kept in files outside the database to reveal that. Someone who
 * controls the database, the checkpoint files AND the signing key is not detected.
 */
export const GENESIS = '0'.repeat(64)
export interface Entry {
  type: string
  /** A role such as person, admin or system. Never a name or an email. */
  actor: string
  subject?: string | null
  payload: Record<string, unknown>
}

const hashOf = (r: { org_id: string; seq: number; at: string; type: string; actor: string; subject: string | null; payload: unknown; prev_hash: string }) =>
  sha256(canonical({ org: r.org_id, seq: r.seq, at: r.at, type: r.type, actor: r.actor, subject: r.subject, payload: r.payload, prev: r.prev_hash }))

/** Must run in the same transaction as the change it records: both are saved, or neither. */
export async function append(sql: Sql, orgId: string, at: Date, e: Entry) {
  await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [orgId])
  const last = (await sql.query('SELECT seq, hash FROM ledger WHERE org_id = $1 ORDER BY seq DESC LIMIT 1', [orgId])).rows[0]
  const row = {
    org_id: orgId, seq: (last?.seq ?? 0) + 1, at: at.toISOString(), type: e.type, actor: e.actor,
    subject: e.subject ?? null, payload: e.payload, prev_hash: last?.hash ?? GENESIS,
  }
  await sql.query(
    'INSERT INTO ledger (org_id, seq, at, type, actor, subject, payload, prev_hash, hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [row.org_id, row.seq, row.at, row.type, row.actor, row.subject, JSON.stringify(row.payload), row.prev_hash, hashOf(row)],
  )
}

export interface Verdict {
  ok: boolean
  entries: number
  badPosition?: number
  problem?: 'missing_entry' | 'broken_link' | 'changed_entry' | 'cut_off' | 'checkpoint_mismatch' | 'invalid_checkpoint'
  checkpoint?: { position: number; at: string } | null
}

export function verifyChain(rows: Row[]): Verdict {
  let prev = GENESIS
  for (const [i, r] of rows.entries()) {
    const bad = (problem: Verdict['problem']) => ({ ok: false, entries: rows.length, badPosition: i + 1, problem: problem! })
    if (r.seq !== i + 1) return bad('missing_entry')
    if (r.prev_hash !== prev) return bad('broken_link')
    if (hashOf(r as any) !== r.hash) return bad('changed_entry')
    prev = r.hash
  }
  return { ok: true, entries: rows.length }
}

const AUD = 'consent-keeper-checkpoint'
export class Checkpoints {
  dir: string
  signer: Signer
  constructor(dir: string, signer: Signer) {
    this.dir = dir
    this.signer = signer
    mkdirSync(dir, { recursive: true })
  }
  #file(orgId: string) { return join(this.dir, `${orgId}.jsonl`) }
  #saved(orgId: string) {
    return existsSync(this.#file(orgId)) ? readFileSync(this.#file(orgId), 'utf8').trim().split('\n').filter(Boolean) : []
  }

  async create(sql: Sql, orgId: string, now: Date) {
    const last = (await sql.query('SELECT seq, hash FROM ledger WHERE org_id = $1 ORDER BY seq DESC LIMIT 1', [orgId])).rows[0]
    if (!last) return null
    const at = now.toISOString()
    const token = await this.signer.sign({ org: orgId, seq: last.seq, hash: last.hash, at }, { audience: AUD, issuedAt: now, type: 'checkpoint+jwt' })
    appendFileSync(this.#file(orgId), token + '\n')
    return { position: last.seq as number, at }
  }

  /** Recalculates every link, then compares the history with every saved checkpoint. Read-only. */
  async verify(sql: Sql, orgId: string, now: Date): Promise<Verdict> {
    const saved = this.#saved(orgId) // read first, so a checkpoint made meanwhile is not mistaken for a loss
    const rows = (await sql.query('SELECT * FROM ledger WHERE org_id = $1 ORDER BY seq', [orgId])).rows
    const chain = verifyChain(rows)
    if (!chain.ok) return chain
    let latest: Verdict['checkpoint'] = null
    for (const token of saved) {
      let c
      try { c = await this.signer.verify(token, { audience: AUD, type: 'checkpoint+jwt', now }) }
      catch { return { ...chain, ok: false, problem: 'invalid_checkpoint' } }
      if (c.org !== orgId) return { ...chain, ok: false, problem: 'invalid_checkpoint' }
      const row = rows[c.seq - 1]
      if (!row) return { ...chain, ok: false, badPosition: rows.length + 1, problem: 'cut_off', checkpoint: { position: c.seq, at: c.at } }
      if (row.hash !== c.hash) return { ...chain, ok: false, badPosition: c.seq, problem: 'checkpoint_mismatch', checkpoint: { position: c.seq, at: c.at } }
      latest = { position: c.seq, at: c.at }
    }
    return { ...chain, checkpoint: latest }
  }
}
