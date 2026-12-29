import { useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { api, type PermissionDetail } from '@/lib/api'
import { useLoad, useStore } from '@/lib/store'
import { LANGUAGE_NAMES } from '@/lib/words'
import { Button, Card, Choice, Facts, Loading, Problem, Screen, StateTag, T, useColors } from '@/ui'
import { Changes, inLang, PurposeFacts } from '@/ui/purpose'

export default function PermissionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(), { t, lang, date, withdraw, waiting, sent, announce } = useStore(), c = useColors()
  const { value: p, error, reload } = useLoad(() => api<PermissionDetail>('GET', `/me/permissions/${id}`), [id, sent])
  const [picked, setPicked] = useState<string | null>(null), [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [failed, setFailed] = useState<unknown>(null)
  if (!p) return <Screen>{error ? <Problem error={error} retry={reload} /> : <Loading />}</Screen>

  const live = p.state === 'granted', offer = !live && p.canGrant && p.current, notice = offer ? p.current! : p.seenNotice, purpose = offer ? p.current!.purpose : p.purpose
  const language = picked && notice.languages.includes(picked) ? picked : notice.languages.includes(lang) ? lang : notice.languages[0]!
  const isWaiting = waiting.includes(p.id)
  const act = async (work: () => Promise<string>) => {
    setBusy(true); setFailed(null)
    try { announce(await work()); setAsking(false); await reload() } catch (e) { setFailed(e); await reload() } finally { setBusy(false) }
  }
  const stop = () => act(async () => ((await withdraw(p.id)) === 'waiting' ? t('waitingText') : t('withdrawnNow', { app: p.app.name })))
  const allow = () => act(async () => { await api('POST', `/me/permissions/${p.id}/grant`, { noticeVersion: p.current!.version, language }); return t('allowedNow') })
  return (
    <Screen footer={<>
      <Problem error={failed} />
      {isWaiting ? <T color={c.warn}>{t('waitingText')}</T> : asking ? <>
        <T kind="strong">{t('withdrawAsk', { app: p.app.name })}</T>
        <Button takeFocus kind="danger" label={t('withdrawYes')} hint={t('withdrawAsk', { app: p.app.name })} busy={busy} onPress={stop} /><Button kind="quiet" label={t('keep')} disabled={busy} onPress={() => setAsking(false)} />
      </> : live ? <Button kind="quiet" label={t('withdraw')} onPress={() => setAsking(true)} />
        : offer ? <Button label={t('allowNow')} busy={busy} onPress={allow} /> : <T color={c.soft}>{t('notOffered')}</T>}
    </>}>
      <View style={{ gap: 8 }}><T kind="title">{inLang(purpose.title, language)}</T><T color={c.soft}>{p.app.name}, {p.app.organization}</T><StateTag state={isWaiting ? 'waiting' : p.state} /></View>
      {offer ? <Changes list={p.current!.changes} language={language} /> : null}
      <Choice label={t('noticeLanguage')} value={language} onChange={setPicked} options={notice.languages.map((l) => ({ value: l, label: LANGUAGE_NAMES[l] ?? l }))} />
      <Card><T>{inLang(purpose.description, language)}</T><PurposeFacts p={purpose} language={language} /></Card>
      <Card>
        <T kind="small">{t(offer ? 'noticeNow' : 'noticeSeen', { v: notice.version })}</T>
        <T kind="heading">{inLang(notice.title, language)}</T><T>{inLang(notice.body, language)}</T>
        <Facts items={[[t(p.state), date(p.decidedAt, true)], ...(p.expiresAt && live ? [[t('lasts'), t('until', { date: date(p.expiresAt) })] as [string, string]] : [])]} />
      </Card>
    </Screen>
  )
}
