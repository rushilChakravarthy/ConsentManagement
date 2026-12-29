import { router, useFocusEffect } from 'expo-router'
import { useCallback } from 'react'
import { api } from '@/lib/api'
import { useLoad, useStore } from '@/lib/store'
import { Button, Empty, LinkRow, Loading, Problem, Screen, T } from '@/ui'

export interface OrgPurpose { id: string; code: string; name: string; dataTypes: string[]; recipients: string[]; retentionDays: number; consentDays: number; retired: boolean }
export default function Purposes() {
  const { data } = useStore(), { value, error, loading, reload } = useLoad(() => api<OrgPurpose[]>('GET', '/org/purposes'))
  useFocusEffect(useCallback(() => { void reload() }, [reload]))
  return (
    <Screen top onRefresh={reload} refreshing={loading}>
      <T kind="title">Purposes</T><T>One purpose is one use of data. People say yes or no to each one.</T>
      <Problem error={error} retry={reload} />
      {!value ? (error ? null : <Loading />) : value.length ? value.map((p) => <LinkRow key={p.id} title={p.name} text={`${p.retired ? 'Retired. ' : ''}${p.dataTypes.map(data).join(', ')}. Kept ${p.retentionDays} days.`} onPress={() => router.push(`/purpose/${p.id}` as never)} />)
        : <Empty icon="pricetags" title="Add your first purpose" text="For example: personalized offers, using past purchases." />}
      <Button icon="add" label="Add a purpose" onPress={() => router.push('/purpose/new' as never)} />
    </Screen>
  )
}
