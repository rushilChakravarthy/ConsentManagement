import { describe, expect, test } from 'vitest'
import { decide, needsAnswer, type NoticePurpose, publishProblems, stateOf, widening } from '../src/domain.ts'

const base: NoticePurpose = { id: '1', code: 'offers', dataTypes: ['email', 'purchases'], recipients: ['Shop'], retentionDays: 90, consentDays: 365, title: {}, description: {} }
const now = new Date('2027-01-10T10:00:00Z'), later = new Date('2027-06-10T10:00:00Z')
const granted = { state: 'granted' as const, expiresAt: later, seen: base }

describe('comparing notice versions', () => {
  test.each([
    ['new data', { dataTypes: ['email', 'purchases', 'location'] }, 'new_data'],
    ['new recipient', { recipients: ['Shop', 'Ads Ltd'] }, 'new_recipient'],
    ['longer retention', { retentionDays: 91 }, 'longer_retention'],
  ])('%s widens the use', (_n, change, kind) => expect(widening(base, { ...base, ...change }).map((c) => c.kind)).toEqual([kind]))
  test('less data, shorter retention or new wording does not', () =>
    expect(widening(base, { ...base, dataTypes: ['email'], retentionDays: 30, title: { en: 'Better words' } })).toEqual([]))
  test('a new purpose widens the use', () => expect(widening(undefined, base)[0]!.kind).toBe('new_purpose'))
})

describe('decisions', () => {
  const ask = (o: object = {}) => decide({ appActive: true, retired: false, current: base, consent: granted, dataTypes: ['email'], now, ...o })
  test('only a live grant allows', () => expect(ask()).toEqual({ allow: true, reason: 'consent_granted' }))
  test.each([
    ['no answer yet', { consent: undefined }, 'no_consent'],
    ['declined', { consent: { ...granted, state: 'declined' } }, 'consent_declined'],
    ['withdrawn', { consent: { ...granted, state: 'withdrawn' } }, 'consent_withdrawn'],
    ['expired this instant', { now: later }, 'consent_expired'],
    ['wider notice', { current: { ...base, retentionDays: 365 } }, 'renewal_required'],
    ['one extra data type', { dataTypes: ['email', 'location'] }, 'data_not_covered'],
    ['no data type named', { dataTypes: [] }, 'data_not_covered'],
    ['data the notice dropped', { current: { ...base, dataTypes: ['purchases'] } }, 'data_not_covered'],
    ['suspended app', { appActive: false }, 'app_suspended'],
    ['retired purpose', { retired: true }, 'purpose_retired'],
    ['purpose not in this app', { current: undefined }, 'unknown_purpose'],
  ])('%s is denied', (_n, o, reason) => expect(ask(o)).toEqual({ allow: false, reason }))
})

test('a "no" is not asked again until the use really widens', () => {
  const no = { ...granted, state: 'declined' as const }
  expect(needsAnswer(no, base, now)).toBe(false)
  expect(needsAnswer(no, { ...base, title: { en: 'New words' } }, now)).toBe(false)
  expect(needsAnswer(no, { ...base, recipients: ['Shop', 'Ads'] }, now)).toBe(true)
  expect(needsAnswer({ ...granted, state: 'withdrawn' }, base, now)).toBe(false)
  expect(stateOf(undefined, base, now)).toBe('requested')
})

test('a notice with one language, or an unchecked list, cannot be published', () => {
  const n = { languages: ['en', 'hi'], title: { en: 'a' }, body: { en: 'a' }, purposes: [{ ...base, title: { en: 'a' }, description: { en: 'a' } }] }
  expect(publishProblems(n, {}).join(' ')).toMatch(/in hi.*checklist/)
})
