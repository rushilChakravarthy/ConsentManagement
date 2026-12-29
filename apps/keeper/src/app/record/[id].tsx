import { useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { api, type Purpose, type Text } from '@/lib/api'
import { useLoad, useStore } from '@/lib/store'
import { LANGUAGE_NAMES } from '@/lib/words'
import { Card, Choice, Facts, Loading, Problem, Screen, StateTag, T } from '@/ui'
import { inLang, PurposeFacts } from '@/ui/purpose'
import type { ConsentRecord } from '../(org)/records'

interface Evidence extends ConsentRecord { noticeHash: string; notice: { languages: string[]; title: Text; body: Text; purposes: Purpose[] }; events: { position: number; at: string; type: string; noticeVersion: number; language: string }[] }
export default function RecordScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(), { date, data } = useStore(), [picked, setPicked] = useState<string | null>(null)
  const { value: r, error, reload } = useLoad(() => api<Evidence>('GET', `/org/records/${id}`), [id])
  if (!r) return <Screen>{error ? <Problem error={error} retry={reload} /> : <Loading />}</Screen>
  const language = picked ?? r.language, p = r.notice.purposes.find((x) => x.code === r.purpose)
  return (
    <Screen>
      <T kind="title">{data(r.purpose)}</T><StateTag state={r.state} />
      <Card><Facts items={[['App', r.app.name], ['Person', r.person], ['Decided', date(r.decidedAt, true)], ['Ends', r.expiresAt ? date(r.expiresAt, true) : ''], ['Notice', `Version ${r.noticeVersion}`], ['Read in', LANGUAGE_NAMES[r.language] ?? r.language]]} /></Card>
      <T kind="heading">What the person saw</T>
      <Choice label="Language" value={language} onChange={setPicked} options={r.notice.languages.map((l) => ({ value: l, label: LANGUAGE_NAMES[l] ?? l }))} />
      <Card tone="tint"><T kind="heading">{inLang(r.notice.title, language)}</T><T>{inLang(r.notice.body, language)}</T>{p ? <><T kind="strong">{inLang(p.title, language)}</T><T>{inLang(p.description, language)}</T><PurposeFacts p={p} language={language} /></> : null}
        <T kind="small">Fingerprint of this notice</T><T kind="mono" selectable>{r.noticeHash}</T></Card>
      <T kind="heading">Every decision</T>
      {r.events.map((e) => <Card key={e.position}><T kind="strong">{data(e.type.replace('consent.', ''))}</T><T kind="small">{date(e.at, true)}. Notice version {e.noticeVersion}. History entry {e.position}.</T></Card>)}
    </Screen>
  )
}
