import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { api } from '@/lib/api'
import { useLoad, useStore } from '@/lib/store'
import { Button, Card, Ic, Loading, Problem, Row, Screen, T, useColors } from '@/ui'

interface Entry { position: number; at: string; type: string; role: string; person: string | null; details: Record<string, any>; hash: string }
interface Verdict { ok: boolean; entries: number; badPosition?: number; problem?: string; checkpoint?: { position: number; at: string } | null }
const PROBLEMS: Record<string, string> = {
  missing_entry: 'An entry is missing here.', broken_link: 'This entry does not follow the one before it.', changed_entry: 'This entry was changed after it was saved.',
  cut_off: 'Entries were removed from the end.', checkpoint_mismatch: 'The history no longer matches a signed checkpoint.', invalid_checkpoint: 'A saved checkpoint has a wrong signature.',
}
const ACTIONS: Record<string, string> = {
  'organization.created': 'Organization created', 'member.added': 'Member added', 'app.created': 'App added', 'app.suspended': 'App suspended', 'app.resumed': 'App resumed', 'credential.created': 'Credential created', 'credential.revoked': 'Credential revoked',
  'purpose.created': 'Purpose added', 'purpose.changed': 'Purpose changed', 'purpose.retired': 'Purpose retired', 'notice.published': 'Notice published', 'account.erased': 'Person deleted their account',
  'consent.granted': 'Consent granted', 'consent.declined': 'Consent declined', 'consent.withdrawn': 'Consent withdrawn', 'consent.expired': 'Consent ended',
}
export default function Ledger() {
  const { date, data, announce } = useStore(), c = useColors(), { value, error, loading, reload, setValue } = useLoad(() => api<Entry[]>('GET', '/org/history'))
  useFocusEffect(useCallback(() => { void reload() }, [reload]))
  const [verdict, setVerdict] = useState<Verdict | null>(null), [busy, setBusy] = useState<string | null>(null), [failed, setFailed] = useState<unknown>(null)
  const act = async (name: string, work: () => Promise<void>) => { setBusy(name); setFailed(null); try { await work() } catch (e) { setFailed(e) } finally { setBusy(null) } }
  const check = () => act('check', async () => { const v = await api<Verdict>('POST', '/org/history/verify'); setVerdict(v); announce(v.ok ? `All ${v.entries} entries are intact.` : 'The history was changed.') })
  const last = value?.at(-1)?.position ?? 1
  return (
    <Screen top onRefresh={reload} refreshing={loading}>
      <T kind="title">History</T><T>Each entry is linked to the one before it. A change to any entry breaks the link.</T>
      {verdict ? <Card tone={verdict.ok ? 'tint' : 'bad'}>
        <Row><Ic name={verdict.ok ? 'shield-checkmark' : 'warning'} color={verdict.ok ? c.brand : c.bad} size={26} /><T kind="heading" color={verdict.ok ? c.brand : c.bad}>{verdict.ok ? `All ${verdict.entries} entries are intact` : verdict.badPosition ? `Problem at entry ${verdict.badPosition}` : 'Problem found'}</T></Row>
        {verdict.ok ? <T>{verdict.checkpoint ? `Also matches the signed checkpoint at entry ${verdict.checkpoint.position}, saved ${date(verdict.checkpoint.at, true)}.` : 'No checkpoint is saved yet, so entries removed from the end would not be noticed. Save one now.'}</T> : <T color={c.bad}>{PROBLEMS[verdict.problem ?? ''] ?? ''}</T>}
      </Card> : null}
      <Problem error={failed} />
      <Button icon="shield-checkmark" label="Check the history" busy={busy === 'check'} disabled={!!busy} onPress={check} />
      <Button kind="quiet" label="Save a signed checkpoint" busy={busy === 'save'} disabled={!!busy} onPress={() => act('save', async () => { const p = await api<{ position: number }>('POST', '/org/history/checkpoint'); setVerdict(null); announce(`Checkpoint saved at entry ${p.position}.`) })} />
      <Problem error={error} retry={reload} />
      {!value ? (error ? null : <Loading />) : value.map((e) => (
        <Card key={e.position}><T kind="strong">{e.position}. {ACTIONS[e.type] ?? e.type}</T>
          <T kind="small">{date(e.at, true)} · by {e.role === 'person' ? 'the person' : e.role === 'system' ? 'the system' : 'an administrator'}{e.details.purpose ? ` · ${data(e.details.purpose)}` : ''}{e.details.version ? ` · version ${e.details.version}` : ''}</T><T kind="mono" numberOfLines={1}>{e.hash}</T></Card>
      ))}
      {value && last > 1 ? <Button kind="plain" label="Show older entries" busy={busy === 'more'} onPress={() => act('more', async () => setValue([...value, ...(await api<Entry[]>('GET', `/org/history?before=${last}`))]))} /> : null}
    </Screen>
  )
}
