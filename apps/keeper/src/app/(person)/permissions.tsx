import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { api, isOffline, type Permission } from '@/lib/api'
import { saved } from '@/lib/storage'
import { useLoad, useStore } from '@/lib/store'
import { Button, Card, Choice, Empty, Ic, Line, Loading, Problem, Row, Screen, StateTag, T, useColors } from '@/ui'
import { inLang } from '@/ui/purpose'

type Filter = 'all' | 'active' | 'stopped' | 'needsYou'
const fits = (p: Permission, f: Filter) => f === 'all' || (f === 'active' ? p.state === 'granted' : f === 'needsYou' ? p.state === 'renewal_required' : p.state !== 'granted')

export default function Permissions() {
  const { t, lang, date, data, waiting, sent, withdraw, announce } = useStore(), c = useColors()
  const [filter, setFilter] = useState<Filter>('all'), [asking, setAsking] = useState<string | null>(null), [busy, setBusy] = useState(false), [failed, setFailed] = useState<unknown>(null), [old, setOld] = useState(false)
  const { value, error, loading, reload } = useLoad(async () => {
    try { const list = await api<Permission[]>('GET', '/me/permissions'); void saved.set('permissions', list); setOld(false); return list }
    catch (e) {
      const last = isOffline(e) ? await saved.get<Permission[] | null>('permissions', null) : null
      if (!last) throw e
      setOld(true); return last
    }
  }, [sent])
  useFocusEffect(useCallback(() => { void reload() }, [reload]))

  const stop = async (ids: string[], app: string) => {
    setBusy(true); setFailed(null)
    try {
      const results = []
      for (const id of ids) results.push(await withdraw(id))
      announce(results.includes('waiting') ? t('waitingText') : t('withdrawnNow', { app }))
      setAsking(null); await reload()
    } catch (e) { setFailed(e) } finally { setBusy(false) }
  }
  const stopAll = async (appId: string, app: string, ids: string[]) => {
    setBusy(true); setFailed(null)
    try { await api('POST', `/me/apps/${appId}/withdraw-all`); announce(t('withdrawnNow', { app })); setAsking(null); await reload() }
    catch (e) { if (isOffline(e)) await stop(ids, app); else setFailed(e) } finally { setBusy(false) }
  }

  if (!value) return <Screen top>{error ? <Problem error={error} retry={reload} /> : <Loading />}</Screen>
  const apps = [...new Set(value.map((p) => p.app.id))].map((id) => ({ app: value.find((p) => p.app.id === id)!.app, all: value.filter((p) => p.app.id === id), list: value.filter((p) => p.app.id === id && fits(p, filter)) })).filter((a) => a.list.length)
  const confirm = (key: string, question: string, yes: string, go: () => void) => asking === key ? (
    <View style={{ gap: 10, paddingTop: 4 }}><T kind="strong">{question}</T><Problem error={failed} />
      <Button takeFocus kind="danger" label={yes} hint={question} busy={busy} onPress={go} /><Button kind="quiet" label={t('keep')} disabled={busy} onPress={() => setAsking(null)} /></View>
  ) : null
  const ask = (key: string) => { setFailed(null); setAsking(key) }

  return (
    <Screen top onRefresh={reload} refreshing={loading}>
      <T kind="title">{t('permissions')}</T>
      {old ? <Card tone="warn"><Row><Ic name="cloud-offline" color={c.warn} /><T color={c.warn}>{t('offline')}</T></Row></Card> : null}
      {!value.length ? <Empty icon="shield-checkmark" title={t('noPermissions')} text={t('noPermissionsText')} /> : <>
        <Choice<Filter> label={t('permissions')} value={filter} onChange={setFilter} options={(['all', 'active', 'stopped', ...(value.some((p) => p.state === 'renewal_required') ? ['needsYou' as const] : [])] as const).map((v) => ({ value: v, label: t(v) }))} />
        {!apps.length ? <T color={c.soft}>{t('nothingHere')}</T> : null}
      </>}
      {apps.map(({ app, all, list }) => {
        const live = all.filter((p) => (p.state === 'granted' || p.state === 'renewal_required') && !waiting.includes(p.id)), allKey = `all-${app.id}`
        return (
          <Card key={app.id}>
            <View><T kind="heading">{app.name}</T><T kind="small">{app.organization}</T></View>
            {list.map((p) => {
              const title = inLang(p.purpose.title, lang), state = waiting.includes(p.id) ? 'waiting' : p.state
              return (
                <View key={p.id} style={{ gap: 8 }}>
                  <Line />
                  <T kind="strong">{title}</T>
                  <StateTag state={state} />
                  <T kind="small">{p.purpose.dataTypes.map(data).join(', ')}{'\n'}{p.state === 'granted' ? t('since', { date: date(p.decidedAt) }) : t('decidedOn', { date: date(p.decidedAt) })}{p.expiresAt && p.state === 'granted' ? ` · ${t('until', { date: date(p.expiresAt) })}` : ''}</T>
                  {state === 'waiting' ? <T kind="small" color={c.warn}>{t('waitingText')}</T> : null}
                  {asking === p.id ? confirm(p.id, t('withdrawAsk', { app: app.name }), t('withdrawYes'), () => stop([p.id], app.name)) : (
                    <Row wrap>
                      {state === 'granted' ? <Button fit kind="quiet" label={t('withdraw')} hint={title} onPress={() => ask(p.id)} /> : null}
                      <Button fit kind={state === 'renewal_required' ? 'main' : 'plain'} label={state === 'renewal_required' ? t('review') : state !== 'granted' && state !== 'waiting' && p.canGrant ? t('allowAgain') : t('details')} hint={title} onPress={() => router.push(`/permission/${p.id}` as never)} />
                    </Row>
                  )}
                </View>
              )
            })}
            {live.length > 1 ? <><Line />{asking === allKey
              ? confirm(allKey, t('withdrawAllAsk', { list: live.map((p) => inLang(p.purpose.title, lang)).join(', ') }), t('withdrawAllYes'), () => stopAll(app.id, app.name, live.map((p) => p.id)))
              : <Button kind="plain" label={t('withdrawAll', { app: app.name })} onPress={() => ask(allKey)} />}</> : null}
          </Card>
        )
      })}
    </Screen>
  )
}
