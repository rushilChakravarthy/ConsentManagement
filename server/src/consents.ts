import type { Row, Sql } from './db.ts'
import { type Ctx, CONSENT_SELECT, currentNotice, DAY, factsOf, plus } from './context.ts'
import { type NoticeContent, type NoticePurpose, stateOf, type StoredState } from './domain.ts'
import { append } from './ledger.ts'
import { queueAlert } from './alerts.ts'

export async function consentRow(sql: Sql, subjectId: string, purposeId: string, lock = false): Promise<Row | undefined> {
  return (await sql.query(`${CONSENT_SELECT} WHERE c.subject_id = $1 AND c.purpose_id = $2 ${lock ? 'FOR UPDATE OF c' : ''}`, [subjectId, purposeId])).rows[0]
}

/** The only place a consent changes. The consent, its history entry and its alert are saved together. */
export async function saveConsent(ctx: Ctx, sql: Sql, o: {
  orgId: string; appId: string; subjectId: string; purpose: NoticePurpose; notice: Row
  language: string; state: StoredState; actor?: string
}) {
  const now = ctx.now()
  const expiresAt = o.state === 'granted' ? plus(now, o.purpose.consentDays * DAY) : null
  await sql.query(
    `INSERT INTO consents (id, subject_id, purpose_id, notice_version_id, language, state, decided_at, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (subject_id, purpose_id) DO UPDATE SET notice_version_id = excluded.notice_version_id, language = excluded.language,
       state = excluded.state, decided_at = excluded.decided_at, expires_at = excluded.expires_at`,
    [crypto.randomUUID(), o.subjectId, o.purpose.id, o.notice.id, o.language, o.state, now, expiresAt],
  )
  await append(sql, o.orgId, now, {
    type: `consent.${o.state}`, actor: o.actor ?? 'person', subject: o.subjectId,
    payload: {
      app: o.appId, purpose: o.purpose.code, dataTypes: o.purpose.dataTypes, noticeVersion: o.notice.version,
      noticeHash: o.notice.content_hash, language: o.language, expiresAt: expiresAt?.toISOString() ?? null,
    },
  })
  await queueAlert(sql, o.appId, { subject: o.subjectId, purpose: o.purpose.code, state: o.state, changedAt: now.toISOString() }, now)
}

/** Withdraws one consent if it can still be withdrawn. Calling it twice is safe. */
export async function withdrawConsent(ctx: Ctx, sql: Sql, c: { subject_id: string; purpose_id: string; app_id: string; org_id: string }) {
  const row = await consentRow(sql, c.subject_id, c.purpose_id, true)
  if (!row || row.state !== 'granted') return false
  const purpose = factsOf(row)!.seen
  await saveConsent(ctx, sql, {
    orgId: c.org_id, appId: c.app_id, subjectId: c.subject_id, purpose, language: row.language, state: 'withdrawn',
    notice: { id: row.notice_version_id, version: row.seen_version, content_hash: row.seen_hash },
  })
  return true
}

/** Records consents that ran out. Checks deny them at the exact time even before this runs. */
export async function sweepExpired(ctx: Ctx) {
  const due = (await ctx.db.query(
    `SELECT c.subject_id, c.purpose_id, s.app_id, a.org_id FROM consents c JOIN subjects s ON s.id = c.subject_id JOIN apps a ON a.id = s.app_id
     WHERE c.state = 'granted' AND c.expires_at <= $1 LIMIT 500`, [ctx.now()],
  )).rows
  for (const d of due)
    await ctx.db.tx(async (sql) => {
      const row = await consentRow(sql, d.subject_id, d.purpose_id, true)
      if (!row || row.state !== 'granted' || row.expires_at > ctx.now()) return
      await saveConsent(ctx, sql, {
        orgId: d.org_id, appId: d.app_id, subjectId: d.subject_id, purpose: factsOf(row)!.seen, language: row.language, state: 'expired', actor: 'system',
        notice: { id: row.notice_version_id, version: row.seen_version, content_hash: row.seen_hash },
      })
    })
  return due.length
}

/** One consent as shown to its owner, with the notice they saw and the newest one. */
export async function describeConsent(ctx: Ctx, sql: Sql, row: Row) {
  const facts = factsOf(row)!
  const latest = await currentNotice(sql, row.app_id)
  const now = (latest!.content as NoticeContent).purposes.find((p) => p.id === row.purpose_id)
  return {
    id: row.id, state: stateOf(facts, now, ctx.now()), decidedAt: row.decided_at, expiresAt: row.expires_at, language: row.language,
    app: { id: row.app_id, name: row.app_name, organization: row.org_name },
    purpose: facts.seen, noticeVersion: row.seen_version,
    canGrant: !!now && !row.retired_at && row.app_status === 'active', currentVersion: latest!.version,
  }
}
export const OWNED_SELECT = `SELECT c.*, n.content AS seen_content, n.version AS seen_version, n.content_hash AS seen_hash,
    a.id AS app_id, a.name AS app_name, a.status AS app_status, o.id AS org_id, o.name AS org_name, p.retired_at, p.code
  FROM consents c JOIN notice_versions n ON n.id = c.notice_version_id JOIN subjects s ON s.id = c.subject_id
  JOIN apps a ON a.id = s.app_id JOIN orgs o ON o.id = a.org_id JOIN purposes p ON p.id = c.purpose_id`
