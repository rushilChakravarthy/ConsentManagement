import * as Linking from 'expo-linking'
import { useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Platform, ScrollView, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getServer, type Offers, setServer, shop } from '@/lib/shop'
import { Button, C, T } from '@/lib/ui'

const REASONS: Record<string, string> = {
  consent_withdrawn: 'You withdrew this permission. We no longer look at what you bought before.', consent_declined: 'You said no, so we do not look at what you bought before.',
  consent_expired: 'Your permission ended. We no longer look at what you bought before.', renewal_required: 'Our use of your data changed. We stopped until you answer again.', platform_unreachable: 'We could not check your permission, so we are not using your past purchases.',
}
export default function Shop() {
  const inset = useSafeAreaInsets(), { choice } = useLocalSearchParams<{ choice?: string }>()
  const [offers, setOffers] = useState<Offers | null>(null), [note, setNote] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState<string | null>(null), [server, setServerText] = useState<string | null>(null)
  const latest = useRef(0)
  // Asks the shop's server each time the screen opens. The server checks consent again.
  const load = useCallback(async () => {
    const turn = ++latest.current
    try { const o = await shop<Offers>('GET', '/offers'); if (turn === latest.current) { setOffers(o); setError(null) } } catch (e: any) { if (turn === latest.current) setError(e.message) }
  }, [])
  useFocusEffect(useCallback(() => {
    void load()
    const timer = setInterval(() => void load(), 15_000), back = AppState.addEventListener('change', (s) => { if (s === 'active') void load() })
    return () => { clearInterval(timer); back.remove() }
  }, [load]))
  useEffect(() => { if (choice) setNote(choice === 'granted' ? 'Thank you. These offers are picked for you.' : choice === 'no_choice' ? 'You did not choose, so nothing changed.' : 'That is fine. You can shop as usual.') }, [choice])

  const act = async (name: string, work: () => Promise<void>) => { setBusy(name); setNote(null); try { await work() } catch (e: any) { setNote(e.message) } finally { setBusy(null) } }
  const personalize = () => act('ask', async () => {
    const r = await shop<{ answered: boolean; url?: string }>('POST', '/consent/start')
    if (r.answered) setNote('You already answered this. To change your mind, open Consent Keeper.')
    else if (Platform.OS === 'web') window.location.assign(r.url!)
    else await Linking.openURL(r.url!)
  })
  const reason = offers && !offers.personalized ? REASONS[offers.reason] : undefined
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ paddingBottom: 32 + inset.bottom }}>
      <View style={{ backgroundColor: C.plum, paddingTop: inset.top + 22, paddingBottom: 22, paddingHorizontal: 20 }}><View style={{ maxWidth: 640, width: '100%', alignSelf: 'center' }}><T heading size={28} bold color="#fff">Corner Shop</T><T color="#F6DCE8">Everyday things, delivered today</T></View></View>
      <View style={{ padding: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <View aria-live="polite" accessibilityLiveRegion="polite">{note ? <View style={{ backgroundColor: C.ink, borderRadius: 12, padding: 14 }}><T color="#fff">{note}</T></View> : null}</View>
        {error ? <View style={{ gap: 10 }}><T>{error}</T><Button quiet label="Try again" onPress={load} /></View> : null}
        {offers ? <>
          <T heading size={22} bold>{offers.personalized ? 'Offers for you' : 'Offers for everyone'}</T>
          {reason ? <T color={C.soft}>{reason}</T> : offers.personalized ? <T color={C.soft}>Based on what you bought before. You can stop this in Consent Keeper.</T> : null}
          {offers.items.map((i) => (
            <View key={i.id} style={{ backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 14, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <View style={{ flex: 1, gap: 2 }}><T bold>{i.name}</T><View style={{ flexDirection: 'row', gap: 8 }}><T bold color={i.was ? C.good : C.ink}>₹{i.price}</T>{i.was ? <T color={C.soft} strike>₹{i.was}</T> : null}</View>{i.why ? <T size={14} color={C.plum}>{i.why}</T> : null}</View>
              <Button quiet label="Buy" hint={i.name} busy={busy === i.id} onPress={() => act(i.id, async () => { await shop('POST', '/orders', { id: i.id }); setNote(`${i.name} is on its way.`) })} />
            </View>
          ))}
          {offers.personalized ? null : <View style={{ backgroundColor: C.tint, borderRadius: 14, padding: 16, gap: 10 }}><T bold size={18}>Want offers picked for you?</T><T>We would look at what you bought before. You decide in Consent Keeper.</T><Button label="Personalize my offers" busy={busy === 'ask'} onPress={personalize} /></View>}
        </> : null}
        {server === null ? <Button quiet label="Shop server address" onPress={async () => setServerText(await getServer())} />
          : <View style={{ gap: 8 }}><T bold>Shop server address</T><TextInput accessibilityLabel="Shop server address" value={server} onChangeText={setServerText} autoCapitalize="none" autoCorrect={false} inputMode="url" style={{ minHeight: 48, borderWidth: 1, borderColor: C.soft, borderRadius: 11, paddingHorizontal: 14, fontSize: 16, color: C.ink, backgroundColor: '#fff' }} />
            <Button label="Save" onPress={async () => { if (/^https?:\/\/[^\s/]+/.test(server.trim())) { await setServer(server); setServerText(null); void load() } }} /></View>}
      </View>
    </ScrollView>
  )
}
