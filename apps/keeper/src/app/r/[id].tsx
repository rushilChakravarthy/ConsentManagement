import * as Linking from 'expo-linking'
import { Redirect, router, useLocalSearchParams, useNavigation } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Platform, View } from 'react-native'
import { api, ApiError, type OpenRequest } from '@/lib/api'
import { useLoad, useStore } from '@/lib/store'
import { LANGUAGE_NAMES, type Key, nearest, say } from '@/lib/words'
import { Button, Card, Choice, Ic, Loading, Problem, Screen, T, Toggle, useColors } from '@/ui'
import { Changes, inLang, PurposeFacts } from '@/ui/purpose'

type Asked = Extract<OpenRequest, { answered: false }>

export default function ConsentRequest() {
  const { id } = useLocalSearchParams<{ id: string }>(), { role } = useStore()
  if (role !== 'person') return <Redirect href={{ pathname: '/sign-in', params: { next: id } }} />
  return <Answer key={id} id={id} />
}

function Answer({ id }: { id: string }) {
  const { lang, announce } = useStore(), c = useColors(), navigation = useNavigation()
  const { value, error, reload } = useLoad(() => api<OpenRequest>('POST', `/me/requests/${id}/open`), [id])
  const [choices, setChoices] = useState<Record<string, boolean>>({}), [picked, setPicked] = useState<string | null>(null)
  const [busy, setBusy] = useState<'answer' | 'leave' | null>(null), [failed, setFailed] = useState<unknown>(null), [done, setDone] = useState<{ text: string; url: string } | null>(null)
  const open = useRef(false)
  const asked: Asked | null = value && !value.answered ? value : null
  const language = asked ? (picked && asked.languages.includes(picked) ? picked : asked.languages.includes(lang) ? lang : asked.languages[0]!) : lang
  const t = (k: Key, v?: Record<string, string | number>) => say(nearest(language, lang), k, v) // the whole page follows the notice's language
  const appName = asked?.app.name ?? t('theApp')
  open.current = !!asked && !done

  // Going back without answering is told to the app as "no choice". Closing the app ends the same way after 10 minutes.
  useEffect(() => navigation.addListener('beforeRemove' as never, () => { if (open.current) void api('POST', `/me/requests/${id}/leave`).catch(() => {}) }), [navigation, id])

  const goBack = (url: string) => { if (Platform.OS === 'web') window.location.assign(url); else void Linking.openURL(url).catch(() => {}) }
  const end = async (what: 'answer' | 'leave') => {
    if (!asked) return
    setBusy(what); setFailed(null)
    try {
      const body = what === 'answer' ? { noticeVersion: asked.noticeVersion, language, choices: Object.fromEntries(asked.purposes.map((p) => [p.code, !!choices[p.code]])) } : undefined
      const { returnUrl } = await api<{ returnUrl: string }>('POST', `/me/requests/${id}/${what}`, body)
      const text = t(what === 'answer' ? 'choicesSaved' : 'noChoice')
      announce(text); setDone({ text, url: returnUrl }); goBack(returnUrl)
    } catch (e) {
      setFailed(e)
      if (e instanceof ApiError && e.code === 'notice_changed') { setChoices({}); void reload() }
    } finally { setBusy(null) }
  }

  const finished = done ?? (value?.answered ? { text: t('alreadyAnswered'), url: value.returnUrl } : null)
  if (finished) return (
    <Screen top>
      <View style={{ alignItems: 'center', gap: 12, paddingVertical: 48 }}><Ic name="checkmark-circle" size={56} color={c.brand} /><T kind="title" center>{finished.text}</T><T center>{t('changeLater')}</T></View>
      <Button label={t('backTo', { app: appName })} onPress={() => goBack(finished.url)} />
      <Button kind="quiet" label={t('permissions')} onPress={() => router.replace('/permissions')} />
    </Screen>
  )
  if (!asked) return <Screen top>{error ? <><Problem error={error} retry={reload} /><Button kind="quiet" label={t('permissions')} onPress={() => router.replace('/permissions')} /></> : <Loading />}</Screen>

  const title = (p: Asked['purposes'][number]) => inLang(p.title, language), n = asked.purposes.filter((p) => choices[p.code]).length
  return (
    <Screen top footer={<>
      <T kind="strong" center>{t('youAllow', { n, total: asked.purposes.length })}</T>
      <Problem error={failed} />
      <Button label={t(n ? 'confirmChoices' : 'confirmNone')} busy={busy === 'answer'} disabled={!!busy} onPress={() => end('answer')} />
      <Button kind="plain" label={t('leave')} hint={t('leaveNote')} busy={busy === 'leave'} disabled={!!busy} onPress={() => end('leave')} />
    </>}>
      <View style={{ gap: 4, paddingTop: 8 }}><T kind="title">{t(asked.renewal ? 'asksAgain' : 'asks', { app: asked.app.name })}</T><T color={c.soft}>{t('from', { org: asked.app.organization })}</T></View>
      <Changes list={asked.purposes.flatMap((p) => p.changes)} titles={Object.fromEntries(asked.purposes.map((p) => [p.code, title(p)]))} language={language} />
      <Choice label={t('noticeLanguage')} value={language} onChange={setPicked} options={asked.languages.map((l) => ({ value: l, label: LANGUAGE_NAMES[l] ?? l }))} />
      <Card><T kind="heading">{inLang(asked.title, language)}</T><T>{inLang(asked.body, language)}</T></Card>
      <T color={c.soft}>{t('chooseEach')}</T>
      {asked.purposes.map((p) => (
        <Card key={p.code}>
          <T kind="heading">{title(p)}</T><T>{inLang(p.description, language)}</T><PurposeFacts p={p} language={language} />
          <Toggle label={`${t('allowThis')}: ${title(p)}`} value={!!choices[p.code]} onChange={(v) => setChoices((x) => ({ ...x, [p.code]: v }))} on={t('granted')} off={t('stopped')} />
        </Card>
      ))}
    </Screen>
  )
}
