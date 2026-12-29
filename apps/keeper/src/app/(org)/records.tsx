import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { api, type State } from '@/lib/api'
import { useLoad, useStore } from '@/lib/store'
import { Choice, Field, LinkRow, Loading, Problem, Screen, StateTag, T, useColors } from '@/ui'
import type { OrgApp } from './apps'
import type { OrgPurpose } from './purposes'

export interface ConsentRecord { id: string; person: string; app: { id: string; name: string }; purpose: string; state: State; decidedAt: string; expiresAt: string | null; noticeVersion: number; language: string }
export default function Records() {
  const { date, data, t } = useStore(), c = useColors()
  const [app, setApp] = useState(''), [purpose, setPurpose] = useState(''), [state, setState] = useState(''), [days, setDays] = useState(''), [person, setPerson] = useState('')
  const lists = useLoad(async () => ({ apps: await api<OrgApp[]>('GET', '/org/apps'), purposes: await api<OrgPurpose[]>('GET', '/org/purposes') }))
  const { value, error, loading, reload } = useLoad(() => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries({ app, purpose, state, person: person.trim(), from: days ? new Date(Date.now() - Number(days) * 86_400_000).toISOString() : '' })) if (v) q.set(k, v)
    return api<{ records: ConsentRecord[]; more: boolean }>('GET', `/org/records?${q}`)
  }, [app, purpose, state, days, person])
  useFocusEffect(useCallback(() => { void reload() }, [reload]))
  const any = (label: string) => ({ value: '', label })
  return (
    <Screen top onRefresh={reload} refreshing={loading}>
      <T kind="title">Consent records</T>
      <Choice label="State" value={state} onChange={setState} options={[any('Any state'), ...(['granted', 'declined', 'withdrawn', 'expired', 'renewal_required'] as const).map((s) => ({ value: s as string, label: s === 'renewal_required' ? 'Needs renewal' : t(s) }))]} />
      {(lists.value?.apps.length ?? 0) > 1 ? <Choice label="App" value={app} onChange={setApp} options={[any('Any app'), ...lists.value!.apps.map((a) => ({ value: a.id, label: a.name }))]} /> : null}
      {(lists.value?.purposes.length ?? 0) > 1 ? <Choice label="Purpose" value={purpose} onChange={setPurpose} options={[any('Any purpose'), ...lists.value!.purposes.map((p) => ({ value: p.code, label: p.name }))]} /> : null}
      <Choice label="Date" value={days} onChange={setDays} options={[any('Any date'), { value: '1', label: 'Last day' }, { value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }]} />
      <Field label="Person id" hint="Records never show a name or an email" value={person} onChangeText={setPerson} autoCapitalize="none" autoCorrect={false} />
      <Problem error={error} retry={reload} />
      {!value ? (error ? null : <Loading />) : <View style={{ gap: 10 }}>
        <T kind="small">{value.records.length === 1 ? '1 record' : `${value.records.length} records`}{value.more ? '. Narrow the search to see the rest.' : ''}</T>
        {value.records.length ? value.records.map((r) => <LinkRow key={r.id} title={`${data(r.purpose)}, ${r.app.name}`} text={`${r.person.slice(0, 14)}… · ${date(r.decidedAt, true)}`} end={<StateTag state={r.state} />} onPress={() => router.push(`/record/${r.id}` as never)} />) : <T color={c.soft}>No records match.</T>}
      </View>}
    </Screen>
  )
}
