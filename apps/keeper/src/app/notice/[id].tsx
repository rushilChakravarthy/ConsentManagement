import { useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { api, type Change, type Text } from '@/lib/api'
import { useLoad, useStore } from '@/lib/store'
import { LANGUAGE_NAMES } from '@/lib/words'
import { Button, Card, Check, Choice, Field, LinkRow, Loading, Problem, Row, Screen, T, useColors } from '@/ui'
import { Changes, inLang } from '@/ui/purpose'
import type { OrgPurpose } from '../(org)/purposes'

interface Draft { languages: string[]; title: Text; body: Text; purposes: { id: string; title: Text; description: Text }[] }
interface View_ { draft: Draft; checklist: Record<string, boolean>; problems: string[]; widerUse: Change[]; versions: { id: string; version: number; widerUse: Change[]; publishedAt: string }[] }
interface Published { version: number; publishedAt: string; languages: string[]; title: Text; body: Text; purposes: { code: string; title: Text; description: Text; dataTypes: string[] }[] }
const CHECKS: Record<string, string> = {
  short_sentences: 'Sentences are short', no_jargon: 'No legal or technical words', says_what_and_why: 'It says what data is used, and why',
  says_how_to_withdraw: 'It says how to withdraw', same_meaning: 'Every language says the same thing',
}

export default function Notice() {
  const { id } = useLocalSearchParams<{ id: string }>(), { role, date, data, announce } = useStore(), c = useColors(), admin = role === 'admin'
  const { value, error, reload, setValue } = useLoad(() => api<View_>('GET', `/org/apps/${id}/notice`), [id])
  const purposes = useLoad(() => api<OrgPurpose[]>('GET', '/org/purposes'))
  const [draft, setDraft] = useState<Draft | null>(null), [checks, setChecks] = useState<Record<string, boolean>>({}), [lang, setLang] = useState('en')
  const [busy, setBusy] = useState<string | null>(null), [failed, setFailed] = useState<unknown>(null), [shown, setShown] = useState<Published | null>(null), [dirty, setDirty] = useState(false)
  useEffect(() => { if (value && !dirty) { setDraft(value.draft); setChecks(value.checklist) } }, [value, dirty])
  if (!value || !draft || !purposes.value) return <Screen>{error ?? purposes.error ? <Problem error={error ?? purposes.error} retry={() => { void reload(); void purposes.reload() }} /> : <Loading />}</Screen>

  const edit = (d: Partial<Draft>) => { setDraft({ ...draft, ...d }); setDirty(true) }
  const editPurpose = (pid: string, key: 'title' | 'description', text: string) => edit({ purposes: draft.purposes.map((p) => (p.id === pid ? { ...p, [key]: { ...p[key], [lang]: text } } : p)) })
  const act = async (name: string, work: () => Promise<void>) => { setBusy(name); setFailed(null); try { await work() } catch (e) { setFailed(e) } finally { setBusy(null) } }
  const save = async () => {
    const live = new Set(purposes.value!.filter((p) => !p.retired).map((p) => p.id))
    const v = await api<View_>('PUT', `/org/apps/${id}/notice`, { ...draft, purposes: draft.purposes.filter((p) => live.has(p.id)), checklist: checks })
    setDirty(false); setValue(v)
    return v
  }
  const publish = () => act('publish', async () => {
    await save()
    const r = await api<{ version: number; widerUse: Change[] }>('POST', `/org/apps/${id}/notice/publish`)
    announce(`Version ${r.version} is published.${r.widerUse.length ? ' People who allowed the wider uses will be asked again.' : ''}`)
    await reload()
  })
  const versions = value.versions.length ? (
    <View style={{ gap: 10 }}><T kind="heading">Published versions</T>
      {value.versions.map((v) => <View key={v.id} style={{ gap: 8 }}>
        <LinkRow title={`Version ${v.version}`} text={`${date(v.publishedAt, true)}${v.widerUse.length ? '. Wider use, so people were asked again' : ''}`} onPress={() => act('view', async () => setShown(shown?.version === v.version ? null : await api('GET', `/org/notices/${v.id}`)))} />
        {shown?.version === v.version ? <Card tone="tint">{shown.languages.map((l) => <View key={l} style={{ gap: 6 }}><T kind="small">{LANGUAGE_NAMES[l]}</T><T kind="heading">{shown.title[l]}</T><T>{shown.body[l]}</T>{shown.purposes.map((p) => <T key={p.code}>{p.title[l]}: {p.description[l]}</T>)}</View>)}</Card> : null}
      </View>)}</View>
  ) : null
  if (!admin) return <Screen>{versions ?? <T>No notice is published yet.</T>}</Screen>
  return (
    <Screen footer={<><Problem error={failed} /><Row><View style={{ flex: 1 }}><Button kind="quiet" label="Save draft" busy={busy === 'save'} disabled={!!busy} onPress={() => act('save', async () => { await save(); announce('Draft saved.') })} /></View>
      <View style={{ flex: 1 }}><Button label="Publish" busy={busy === 'publish'} disabled={!!busy} onPress={publish} /></View></Row></>}>
      <Card><T kind="heading">Languages</T><T>Choose at least two. Every version must be complete in each one.</T>
        {Object.entries(LANGUAGE_NAMES).map(([l, n]) => <Check key={l} label={n} value={draft.languages.includes(l)} onChange={(v) => { const next = v ? [...draft.languages, l] : draft.languages.filter((x) => x !== l); if (next.length) { edit({ languages: next }); if (!next.includes(lang)) setLang(next[0]!) } }} />)}</Card>
      <Choice label="Write in" value={lang} onChange={setLang} options={draft.languages.map((l) => ({ value: l, label: LANGUAGE_NAMES[l]! }))} />
      <Field label={`Title in ${LANGUAGE_NAMES[lang]}`} value={draft.title[lang] ?? ''} onChangeText={(s) => edit({ title: { ...draft.title, [lang]: s } })} />
      <Field label={`Notice in ${LANGUAGE_NAMES[lang]}`} multiline value={draft.body[lang] ?? ''} onChangeText={(s) => edit({ body: { ...draft.body, [lang]: s } })} />
      <T kind="heading">Purposes this app asks for</T>
      {purposes.value.filter((p) => !p.retired).map((p) => {
        const d = draft.purposes.find((x) => x.id === p.id)
        return <Card key={p.id}><Check label={p.name} value={!!d} onChange={(v) => edit({ purposes: v ? [...draft.purposes, { id: p.id, title: { en: p.name }, description: {} }] : draft.purposes.filter((x) => x.id !== p.id) })} /><T kind="small">{p.dataTypes.map(data).join(', ')}. Kept {p.retentionDays} days.</T>
          {d ? <><Field label={`Name people see, in ${LANGUAGE_NAMES[lang]}`} value={d.title[lang] ?? ''} onChangeText={(s) => editPurpose(p.id, 'title', s)} /><Field label={`What it does, in ${LANGUAGE_NAMES[lang]}`} multiline value={d.description[lang] ?? ''} onChangeText={(s) => editPurpose(p.id, 'description', s)} /></> : null}</Card>
      })}
      {!purposes.value.some((p) => !p.retired) ? <T color={c.soft}>Add a purpose first, in the Purposes tab.</T> : null}
      <Card><T kind="heading">Plain-language checklist</T>{Object.entries(CHECKS).map(([k, label]) => <Check key={k} label={label} value={!!checks[k]} onChange={(v) => { setChecks({ ...checks, [k]: v }); setDirty(true) }} />)}</Card>
      <Changes list={value.widerUse} titles={Object.fromEntries(purposes.value.map((p) => [p.code, inLang(draft.purposes.find((d) => d.id === p.id)?.title ?? {}, 'en') || p.name]))} />
      {!dirty && value.problems.length ? <Card><T kind="strong">Before you can publish</T>{value.problems.map((p) => <T key={p}>{p}</T>)}</Card> : null}
      {versions}
    </Screen>
  )
}
