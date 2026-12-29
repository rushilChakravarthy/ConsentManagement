/** Pure consent rules. No database, clock or network here, so every rule is easy to test. */

export const LANGUAGES = ['en', 'hi', 'ta', 'te', 'ml', 'kn'] as const
export type Text = Record<string, string>
export interface NoticePurpose {
  id: string
  code: string
  dataTypes: string[]
  recipients: string[]
  retentionDays: number
  consentDays: number
  title: Text
  description: Text
}
export interface NoticeContent {
  languages: string[]
  title: Text
  body: Text
  purposes: NoticePurpose[]
}
export type StoredState = 'granted' | 'declined' | 'withdrawn' | 'expired'
export type ConsentState = StoredState | 'requested' | 'renewal_required'
export interface Change {
  purpose: string
  kind: 'new_purpose' | 'new_data' | 'new_recipient' | 'longer_retention'
  items: string[]
}

const added = (before: string[], after: string[]) => after.filter((x) => !before.includes(x))

/** What `after` allows that `before` did not. An empty list means the scope did not widen. */
export function widening(before: NoticePurpose | undefined, after: NoticePurpose): Change[] {
  if (!before) return [{ purpose: after.code, kind: 'new_purpose', items: after.dataTypes }]
  const out: Change[] = []
  const data = added(before.dataTypes, after.dataTypes)
  const recipients = added(before.recipients, after.recipients)
  if (data.length) out.push({ purpose: after.code, kind: 'new_data', items: data })
  if (recipients.length) out.push({ purpose: after.code, kind: 'new_recipient', items: recipients })
  if (after.retentionDays > before.retentionDays)
    out.push({ purpose: after.code, kind: 'longer_retention', items: [String(before.retentionDays), String(after.retentionDays)] })
  return out
}
export const noticeWidening = (before: NoticeContent | undefined, after: NoticeContent) =>
  before ? after.purposes.flatMap((p) => widening(before.purposes.find((b) => b.id === p.id), p)) : []

export interface ConsentFacts {
  state: StoredState
  expiresAt: Date | null
  /** The purpose as it was worded in the notice the person saw. */
  seen: NoticePurpose
}
/** `current` is the purpose in the newest published notice, if it is still there. */
export function stateOf(c: ConsentFacts | undefined, current: NoticePurpose | undefined, now: Date): ConsentState {
  if (!c) return 'requested'
  if (c.state !== 'granted') return c.state
  if (c.expiresAt && c.expiresAt <= now) return 'expired'
  if (current && widening(c.seen, current).length) return 'renewal_required'
  return 'granted'
}

/** Should the person be asked again? A "no" is respected exactly like a "yes". */
export function needsAnswer(c: ConsentFacts | undefined, current: NoticePurpose, now: Date): boolean {
  const s = stateOf(c, current, now)
  if (s === 'requested' || s === 'expired' || s === 'renewal_required') return true
  return s !== 'granted' && widening(c!.seen, current).length > 0
}

export type Reason =
  | 'consent_granted' | 'app_suspended' | 'unknown_purpose' | 'purpose_retired' | 'no_consent' | 'consent_declined'
  | 'consent_withdrawn' | 'consent_expired' | 'renewal_required' | 'data_not_covered'

export function decide(o: {
  appActive: boolean; retired: boolean; current: NoticePurpose | undefined
  consent: ConsentFacts | undefined; dataTypes: string[]; now: Date
}): { allow: boolean; reason: Reason } {
  const deny = (reason: Reason) => ({ allow: false, reason })
  if (!o.appActive) return deny('app_suspended')
  if (o.retired) return deny('purpose_retired')
  if (!o.current) return deny('unknown_purpose')
  const s = stateOf(o.consent, o.current, o.now)
  if (s === 'requested') return deny('no_consent')
  if (s === 'renewal_required') return deny('renewal_required')
  if (s !== 'granted') return deny(`consent_${s}`)
  const covered = (d: string) => o.consent!.seen.dataTypes.includes(d) && o.current!.dataTypes.includes(d)
  if (!o.dataTypes.length || !o.dataTypes.every(covered)) return deny('data_not_covered')
  return { allow: true, reason: 'consent_granted' }
}

export const CHECKLIST = ['short_sentences', 'no_jargon', 'says_what_and_why', 'says_how_to_withdraw', 'same_meaning'] as const

/** Everything that stops a draft from being published, in words an administrator can act on. */
export function publishProblems(n: NoticeContent, checklist: Record<string, boolean>): string[] {
  const out: string[] = []
  if (n.languages.length < 2) out.push('Add a second language.')
  if (!n.purposes.length) out.push('Choose at least one purpose.')
  for (const l of n.languages) {
    if (!n.title[l]?.trim()) out.push(`Add a title in ${l}.`)
    if (!n.body[l]?.trim()) out.push(`Add the notice text in ${l}.`)
    for (const p of n.purposes) {
      if (!p.title[l]?.trim()) out.push(`Add a title for "${p.code}" in ${l}.`)
      if (!p.description[l]?.trim()) out.push(`Add a description for "${p.code}" in ${l}.`)
    }
  }
  if (CHECKLIST.some((c) => !checklist[c])) out.push('Confirm every item in the plain-language checklist.')
  return out
}
