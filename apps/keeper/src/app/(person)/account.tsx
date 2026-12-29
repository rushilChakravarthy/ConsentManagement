import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { api } from '@/lib/api'
import { saveFile } from '@/lib/save-file'
import { useLoad, useStore } from '@/lib/store'
import { LANGUAGE_NAMES, type Lang } from '@/lib/words'
import { Button, Card, Choice, Field, Line, Loading, Problem, Row, Screen, T } from '@/ui'

interface Phone { id: string; device: string; lastSeen: string; thisPhone: boolean }
export default function Account() {
  const { t, lang, setLang, date, signOut, waiting, announce } = useStore()
  const { value, error, reload } = useLoad(async () => ({ me: await api<{ name: string; email: string }>('GET', '/me'), phones: await api<Phone[]>('GET', '/me/sessions') }))
  useFocusEffect(useCallback(() => { void reload() }, [reload]))
  const [open, setOpen] = useState<'export' | 'delete' | 'out' | null>(null), [password, setPassword] = useState(''), [busy, setBusy] = useState<string | null>(null), [failed, setFailed] = useState<unknown>(null)
  const show = (o: typeof open) => { setOpen(o); setPassword(''); setFailed(null) }
  const act = async (name: string, work: () => Promise<void>) => { setBusy(name); setFailed(null); try { await work() } catch (e) { setFailed(e) } finally { setBusy(null) } }
  const confirmed = async () => { await api('POST', '/me/confirm-password', { password }) }
  const download = (format: 'json' | 'csv') => act(format, async () => {
    await confirmed()
    const out = await api('GET', `/me/export?format=${format}`)
    await saveFile(`consent-history.${format}`, format === 'json' ? 'application/json' : 'text/csv', format === 'json' ? JSON.stringify(out, null, 2) : out)
    announce(t('fileReady')); show(null)
  })
  const ask = <Field label={t('password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
  return (
    <Screen top>
      <T kind="title">{t('account')}</T>
      <Problem error={error} retry={reload} />
      {value ? <Card><T kind="strong">{value.me.name}</T><T kind="small">{value.me.email}</T></Card> : error ? null : <Loading />}
      <Card><T kind="heading">{t('language')}</T><Choice<Lang> label={t('language')} value={lang} onChange={setLang} options={(['en', 'hi'] as const).map((v) => ({ value: v, label: LANGUAGE_NAMES[v]! }))} /></Card>
      {value ? <Card><T kind="heading">{t('phones')}</T>{value.phones.map((p) => <Row key={p.id} wrap between>
        <T>{p.device}{'\n'}<T kind="small">{p.thisPhone ? t('thisPhone') : t('lastSeen', { date: date(p.lastSeen, true) })}</T></T>
        {p.thisPhone ? null : <Button fit kind="quiet" label={t('signOutPhone', { name: p.device })} busy={busy === p.id} onPress={() => act(p.id, async () => { await api('DELETE', `/me/sessions/${p.id}`); announce(t('phoneOut')); await reload() })} />}
      </Row>)}</Card> : null}
      <Card>
        <T kind="heading">{t('download')}</T><T>{t('downloadText')}</T>
        {open === 'export' ? <>{ask}<Problem error={failed} /><Button label={t('asJson')} disabled={!password || !!busy} busy={busy === 'json'} onPress={() => download('json')} /><Button kind="quiet" label={t('asCsv')} disabled={!password || !!busy} busy={busy === 'csv'} onPress={() => download('csv')} /></>
          : <Button kind="quiet" icon="download-outline" label={t('download')} onPress={() => show('export')} />}
      </Card>
      {open === 'out' ? <Card tone="warn"><T>{t('signOutWaiting')}</T><Button kind="danger" label={t('signOutAnyway')} onPress={signOut} /><Button kind="quiet" label={t('cancel')} onPress={() => show(null)} /></Card>
        : <Button kind="quiet" label={t('signOut')} onPress={() => (waiting.length ? show('out') : void signOut())} />}
      <Line />
      {open === 'delete' ? <Card tone="bad"><T>{t('deleteText')}</T>{ask}<Problem error={failed} />
        <Button kind="danger" label={t('deleteYes')} disabled={!password} busy={busy === 'delete'} onPress={() => act('delete', async () => { await confirmed(); await api('DELETE', '/me'); await signOut() })} />
        <Button kind="quiet" label={t('cancel')} onPress={() => show(null)} /></Card>
        : <Button kind="plain" label={t('deleteAccount')} onPress={() => show('delete')} />}
    </Screen>
  )
}
