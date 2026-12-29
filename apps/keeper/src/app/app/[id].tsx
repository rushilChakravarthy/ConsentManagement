import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { api } from '@/lib/api'
import { useLoad, useStore } from '@/lib/store'
import { Button, Card, Facts, Line, LinkRow, Loading, Problem, Row, Screen, T, useColors } from '@/ui'
import type { OrgApp } from '../(org)/apps'

interface Detail extends OrgApp { noticeVersion: number | null; credentials: { clientId: string; createdAt: string; endsAt: string | null; status: 'active' | 'revoked' | 'ended' }[] }
export default function AppScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(), { role, date, announce } = useStore(), c = useColors(), admin = role === 'admin'
  const { value: a, error, reload } = useLoad(() => api<Detail>('GET', `/org/apps/${id}`), [id])
  useFocusEffect(useCallback(() => { void reload() }, [reload]))
  const [asking, setAsking] = useState<string | null>(null), [busy, setBusy] = useState(false), [failed, setFailed] = useState<unknown>(null), [fresh, setFresh] = useState<{ clientId: string; clientSecret: string } | null>(null)
  if (!a) return <Screen>{error ? <Problem error={error} retry={reload} /> : <Loading />}</Screen>
  const act = async (work: () => Promise<string>) => { setBusy(true); setFailed(null); try { announce(await work()); setAsking(null); await reload() } catch (e) { setFailed(e) } finally { setBusy(false) } }
  const live = a.credentials.some((x) => x.status === 'active')
  const confirm = (question: string, yes: string, go: () => void) => <><T kind="strong">{question}</T><Problem error={failed} /><Button kind="danger" label={yes} busy={busy} onPress={go} /><Button kind="quiet" label="Cancel" disabled={busy} onPress={() => setAsking(null)} /></>
  const create = () => act(async () => { setFresh(await api('POST', `/org/apps/${id}/credentials`, {})); return 'Credential created. Copy the secret now.' })
  return (
    <Screen>
      <T kind="title">{a.name}</T>
      {a.status === 'suspended' ? <Card tone="warn"><T color={c.warn}>Suspended. Every check is denied until you resume it. Consent records are kept.</T></Card> : null}
      <Card><Facts items={[['Return link', a.returnUrl], ['Alert address', a.alertUrl ?? 'None']]} /></Card>
      <LinkRow icon="document-text" title="Privacy notice" text={a.noticeVersion ? `Version ${a.noticeVersion} is published` : 'Not published yet, so this app cannot ask for consent'} onPress={() => router.push(`/notice/${id}` as never)} />
      <Card>
        <T kind="heading">Credentials</T>
        <T>Your app’s server uses a credential to connect. Never put the secret in a phone app.</T>
        {fresh ? <Card tone="warn"><T kind="strong" color={c.warn}>Copy this secret now. It is not shown again.</T>
          <T kind="small" color={c.warn}>Client id</T><T kind="mono" selectable>{fresh.clientId}</T><T kind="small" color={c.warn}>Client secret</T><T kind="mono" selectable>{fresh.clientSecret}</T>
          <Button kind="quiet" label="I have saved it" onPress={() => setFresh(null)} /></Card> : null}
        {a.credentials.map((x) => (
          <View key={x.clientId} style={{ gap: 8 }}><Line /><T kind="mono" selectable>{x.clientId}</T>
            <T kind="small">{x.status === 'active' ? 'Active' : x.status === 'revoked' ? 'Revoked' : 'Ended'}, created {date(x.createdAt)}{x.status === 'active' && x.endsAt ? `. Replaced: stops working ${date(x.endsAt, true)}` : ''}</T>
            {!admin || x.status !== 'active' ? null : asking === x.clientId ? confirm('Revoke this credential? It stops at once and can never be used again.', 'Yes, revoke', () => act(async () => { await api('POST', `/org/credentials/${x.clientId}/revoke`); return 'Credential revoked.' }))
              : <Button kind="quiet" fit label="Revoke" hint={x.clientId} onPress={() => { setFailed(null); setAsking(x.clientId) }} />}</View>
        ))}
        {!admin ? null : asking === 'new' ? confirm('Replace the credential? The old one keeps working for 24 hours, so your app stays online.', 'Create new credential', create)
          : <><Problem error={asking ? null : failed} /><Button label={live ? 'Replace credential' : 'Create credential'} busy={busy && !asking} onPress={() => (live ? setAsking('new') : void create())} /></>}
      </Card>
      {!admin ? null : a.status === 'suspended' ? <Button label="Resume app" busy={busy} onPress={() => act(async () => { await api('POST', `/org/apps/${id}/resume`); return 'App resumed.' })} />
        : asking === 'suspend' ? <Card>{confirm('Suspend this app? Every new check is denied until you resume it.', 'Yes, suspend', () => act(async () => { await api('POST', `/org/apps/${id}/suspend`); return 'App suspended.' }))}</Card>
        : <Button kind="plain" label="Suspend app" onPress={() => { setFailed(null); setAsking('suspend') }} />}
    </Screen>
  )
}
