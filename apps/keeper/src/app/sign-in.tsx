import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { useStore } from '@/lib/store'
import { LANGUAGE_NAMES, type Lang } from '@/lib/words'
import { Button, Choice, Field, Ic, Problem, Row, Screen, T, useColors } from '@/ui'

export default function SignIn() {
  const { t, signIn, lang, setLang } = useStore(), c = useColors(), { next } = useLocalSearchParams<{ next?: string }>()
  const [as, setAs] = useState<'person' | 'organization'>('person'), [email, setEmail] = useState(''), [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(null)
  const submit = async () => {
    setBusy(true); setError(null)
    try { const role = await signIn('/auth/sign-in', { as, email: email.trim(), password }); router.replace(role === 'person' && next ? `/r/${next}` as never : '/') }
    catch (e) { setError(e); setBusy(false) }
  }
  return (
    <Screen top>
      <Row between wrap>
        <Row><View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: c.brand, alignItems: 'center', justifyContent: 'center' }}><Ic name="shield-checkmark" color={c.onBrand} size={24} /></View><T kind="heading">Consent Keeper</T></Row>
        <Choice<Lang> label={t('language')} value={lang} onChange={setLang} options={(['en', 'hi'] as const).map((v) => ({ value: v, label: LANGUAGE_NAMES[v]! }))} />
      </Row>
      <View style={{ paddingVertical: 18 }}><T kind="title">{next ? t('signInFirst') : t('tagline')}</T></View>
      {next ? null : <Choice label={t('signIn')} value={as} onChange={setAs} options={[{ value: 'person', label: t('forMe') }, { value: 'organization', label: t('forOrg') }]} />}
      <Field label={t('email')} value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
      <Field label={t('password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" onSubmitEditing={submit} />
      <Problem error={error} />
      <Button label={t('signIn')} onPress={submit} busy={busy} disabled={!email || !password} />
      <Button kind="quiet" label={t('signUp')} onPress={() => router.push({ pathname: '/sign-up', params: { as, ...(next ? { next } : {}) } })} />
      <Row between wrap>
        {as === 'person' ? <Button kind="plain" fit label={t('forgot')} onPress={() => router.push('/forgot')} /> : <View />}
        <Button kind="plain" fit label={t('server')} onPress={() => router.push('/server')} />
      </Row>
    </Screen>
  )
}
