import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { Button, Field, Problem, Screen } from '@/ui'

export default function Reset() {
  const { t, announce } = useStore(), { token } = useLocalSearchParams<{ token?: string }>()
  const [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(null)
  const submit = async () => {
    setBusy(true); setError(null)
    try { await api('POST', '/auth/reset', { token: token ?? '-', password }); announce(t('passwordSaved')); router.replace('/sign-in') }
    catch (e) { setError(e); setBusy(false) }
  }
  return (
    <Screen>
      <Field label={t('newPassword')} hint={t('passwordHint')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" onSubmitEditing={submit} />
      <Problem error={error} />
      <Button label={t('savePassword')} onPress={submit} busy={busy} disabled={password.length < 10} />
    </Screen>
  )
}
