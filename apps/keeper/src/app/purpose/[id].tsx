import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { useLoad, useStore } from '@/lib/store'
import { Button, Card, Check, Field, Loading, Problem, Screen, T } from '@/ui'
import type { OrgPurpose } from '../(org)/purposes'

const COMMON = ['name', 'email', 'phone_number', 'address', 'location', 'date_of_birth', 'purchase_history', 'app_usage', 'step_count', 'heart_rate']
const code = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 40)
const list = (s: string) => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))]

export default function PurposeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(), isNew = id === 'new', { data, announce } = useStore()
  const { value: p, error, reload } = useLoad(async () => (isNew ? null : (await api<OrgPurpose[]>('GET', '/org/purposes')).find((x) => x.id === id) ?? null), [id])
  const [name, setName] = useState(''), [types, setTypes] = useState<string[]>([]), [other, setOther] = useState(''), [recipients, setRecipients] = useState(''), [keep, setKeep] = useState('90'), [lasts, setLasts] = useState('365')
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState<unknown>(null), [retiring, setRetiring] = useState(false)
  useEffect(() => {
    if (!p) return
    setName(p.name); setTypes(p.dataTypes.filter((d) => COMMON.includes(d))); setOther(p.dataTypes.filter((d) => !COMMON.includes(d)).join(', ')); setRecipients(p.recipients.join(', ')); setKeep(String(p.retentionDays)); setLasts(String(p.consentDays))
  }, [p])
  if (!isNew && !p) return <Screen>{error ? <Problem error={error} retry={reload} /> : <Loading />}</Screen>
  const act = async (work: () => Promise<string>) => { setBusy(true); setFailed(null); try { announce(await work()); router.back() } catch (e) { setFailed(e) } finally { setBusy(false) } }
  const dataTypes = [...new Set([...types, ...list(other).map(code).filter(Boolean)])]
  const save = () => act(async () => {
    const body = { name: name.trim(), dataTypes, recipients: list(recipients), retentionDays: Number(keep), consentDays: Number(lasts) }
    if (isNew) await api('POST', '/org/purposes', { code: code(name), ...body }); else await api('PUT', `/org/purposes/${id}`, body)
    return isNew ? 'Purpose added.' : 'Purpose saved. Publish the notice again to use it.'
  })
  if (p?.retired) return <Screen><T kind="title">{p.name}</T><Card><T>This purpose is retired. Nobody is asked for it and every check is denied. Past records stay in the history.</T></Card></Screen>
  return (
    <Screen footer={<><Problem error={failed} /><Button label={isNew ? 'Add purpose' : 'Save changes'} busy={busy && !retiring} disabled={code(name).length < 2 || !dataTypes.length || !(Number(keep) > 0) || !(Number(lasts) > 0)} onPress={save} /></>}>
      {isNew ? null : <T>Changes reach people only when you publish the notice again. If the use is wider, they are asked again.</T>}
      <Field label="Name" hint={isNew ? (name ? `Developers use the code ${code(name)}` : 'For example: Personalized offers') : `Code: ${p!.code}`} value={name} onChangeText={setName} />
      <Card><T kind="heading">Data it uses</T>{COMMON.map((d) => <Check key={d} label={data(d)} value={types.includes(d)} onChange={(v) => setTypes((x) => (v ? [...x, d] : x.filter((y) => y !== d)))} />)}
        <Field label="Other data" hint="Separate with commas" value={other} onChangeText={setOther} /></Card>
      <Field label="Who else sees it" hint="Names of companies, separated with commas" value={recipients} onChangeText={setRecipients} />
      <Field label="Days the data is kept" value={keep} onChangeText={setKeep} inputMode="numeric" />
      <Field label="Days a permission lasts" hint="After this, people are asked again" value={lasts} onChangeText={setLasts} inputMode="numeric" />
      {isNew ? null : retiring ? <Card tone="bad"><T>Retire this purpose? Nobody is asked for it again and every check is denied. This cannot be undone.</T>
        <Button kind="danger" label="Yes, retire" busy={busy} onPress={() => act(async () => { await api('POST', `/org/purposes/${id}/retire`); return 'Purpose retired.' })} /><Button kind="quiet" label="Cancel" onPress={() => setRetiring(false)} /></Card>
        : <Button kind="plain" label="Retire purpose" onPress={() => setRetiring(true)} />}
    </Screen>
  )
}
