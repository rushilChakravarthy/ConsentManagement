import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { api } from '@/lib/api'
import { useLoad, useStore } from '@/lib/store'
import { Button, Card, Empty, Field, LinkRow, Loading, Problem, Screen, T, useColors } from '@/ui'

export interface OrgApp { id: string; name: string; returnUrl: string; alertUrl: string | null; status: 'active' | 'suspended' }
export default function Apps() {
  const { role, announce } = useStore(), c = useColors()
  const { value, error, loading, reload } = useLoad(async () => ({ org: await api<{ name: string }>('GET', '/org'), apps: await api<OrgApp[]>('GET', '/org/apps') }))
  useFocusEffect(useCallback(() => { void reload() }, [reload]))
  const [adding, setAdding] = useState(false), [name, setName] = useState(''), [returnUrl, setReturnUrl] = useState('https://'), [alertUrl, setAlertUrl] = useState(''), [busy, setBusy] = useState(false), [failed, setFailed] = useState<unknown>(null)
  const add = async () => {
    setBusy(true); setFailed(null)
    try {
      const a = await api<OrgApp>('POST', '/org/apps', { name: name.trim(), returnUrl: returnUrl.trim(), ...(alertUrl.trim() ? { alertUrl: alertUrl.trim() } : {}) })
      announce(`${a.name} added.`); setAdding(false); setName(''); setReturnUrl('https://'); setAlertUrl(''); router.push(`/app/${a.id}` as never)
    } catch (e) { setFailed(e) } finally { setBusy(false) }
  }
  return (
    <Screen top onRefresh={reload} refreshing={loading}>
      <T kind="title">{value?.org.name ?? 'Apps'}</T>
      <Problem error={error} retry={reload} />
      {!value ? (error ? null : <Loading />) : value.apps.length ? value.apps.map((a) => <LinkRow key={a.id} icon="phone-portrait" title={a.name} text={a.status === 'active' ? 'Active' : 'Suspended: every check is denied'} onPress={() => router.push(`/app/${a.id}` as never)} />)
        : adding ? null : <Empty icon="apps" title="Add your first app" text="An app can ask people for consent once it is added, has a published notice and has a credential." />}
      {role !== 'admin' || !value ? null : adding ? (
        <Card>
          <T kind="heading">Add an app</T>
          <Field label="Name" value={name} onChangeText={setName} />
          <Field label="Return link" hint="People come back here after they choose. It must be an https link that your app opens." value={returnUrl} onChangeText={setReturnUrl} autoCapitalize="none" autoCorrect={false} inputMode="url" />
          <Field label="Alert address (optional)" hint="We tell this address when consent changes, so your app can stop sooner." value={alertUrl} onChangeText={setAlertUrl} autoCapitalize="none" autoCorrect={false} inputMode="url" />
          <Problem error={failed} />
          <Button label="Add app" busy={busy} disabled={!name.trim() || returnUrl.length < 10} onPress={add} /><Button kind="plain" label="Cancel" onPress={() => setAdding(false)} />
        </Card>
      ) : <Button kind={value.apps.length ? 'quiet' : 'main'} icon="add" label="Add an app" onPress={() => setAdding(true)} />}
      {role === 'auditor' ? <T kind="small" color={c.soft}>You are signed in as an auditor. You can read everything here and change nothing.</T> : null}
    </Screen>
  )
}
