import { useFocusEffect } from 'expo-router'
import { useCallback } from 'react'
import { api, type State } from '@/lib/api'
import { useLoad, useStore } from '@/lib/store'
import { inLang } from '@/ui/purpose'
import { Card, Empty, Grow, Loading, Problem, Row, Screen, StateTag, T } from '@/ui'

interface Decision { at: string; decision: State; app: string; organization: string; purpose: string; purposeTitle: Record<string, string>; dataTypes: string[]; noticeVersion: number }
export default function History() {
  const { t, lang, date, data } = useStore(), { value, error, loading, reload } = useLoad(() => api<Decision[]>('GET', '/me/history'))
  useFocusEffect(useCallback(() => { void reload() }, [reload]))
  return (
    <Screen top onRefresh={reload} refreshing={loading}>
      <T kind="title">{t('history')}</T>
      <Problem error={error} retry={reload} />
      {!value ? (error ? null : <Loading />) : !value.length ? <Empty icon="list" title={t('noHistory')} text={t('noHistoryText')} /> : value.map((d, i) => (
        <Card key={i}><Row wrap between><Grow><T kind="strong">{d.app}: {inLang(d.purposeTitle, lang) || data(d.purpose)}</T></Grow><StateTag state={d.decision} /></Row>
          <T kind="small">{d.dataTypes.map(data).join(', ')}{'\n'}{date(d.at, true)} · {t('version', { v: d.noticeVersion })}</T></Card>
      ))}
    </Screen>
  )
}
