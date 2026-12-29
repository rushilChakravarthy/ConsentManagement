import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { useStore } from '@/lib/store'
import { Button, Field, Problem, Screen, T } from '@/ui'

export default function SignUp() {
  const { t, signIn } = useStore(), { as, next } = useLocalSearchParams<{ as?: string; next?: string }>(), org = as === 'organization'
  const [name, setName] = useState(''), [email, setEmail] = useState(''), [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(null)
  const submit = async () => {
    setBusy(true); setError(null)
    try {
      await signIn(org ? '/auth/organization/sign-up' : '/auth/person/sign-up', { [org ? 'organization' : 'name']: name.trim(), email: email.trim(), password })
      router.dismissTo(!org && next ? `/r/${next}` as never : '/')
    } catch (e) { setError(e); setBusy(false) }
  }
  return (
    <Screen>
      {org ? <T>You become the first administrator of this organization.</T> : null}
      <Field label={org ? 'Organization name' : t('yourName')} value={name} onChangeText={setName} autoComplete={org ? 'organization' : 'name'} />
      <Field label={t('email')} value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
      <Field label={t('password')} hint={t('passwordHint')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" onSubmitEditing={submit} />
      <Problem error={error} />
      <Button label={t('signUp')} onPress={submit} busy={busy} disabled={!name.trim() || !email || password.length < 10} />
      <Button kind="plain" label={t('haveAccount')} onPress={() => router.back()} />
    </Screen>
  )
}
