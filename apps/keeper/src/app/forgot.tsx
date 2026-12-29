import { useState } from 'react'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { Button, Card, Field, Problem, Screen, T } from '@/ui'

export default function Forgot() {
  const { t } = useStore(), [email, setEmail] = useState(''), [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle'), [error, setError] = useState<unknown>(null)
  const send = async () => {
    setState('busy'); setError(null)
    try { await api('POST', '/auth/forgot', { email: email.trim() }); setState('sent') } catch (e) { setError(e); setState('idle') }
  }
  return (
    <Screen>
      <T>{t('forgotText')}</T>
      <Field label={t('email')} value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
      <Problem error={error} />
      {state === 'sent' ? <Card tone="tint"><T>{t('linkSent')}</T></Card> : null}
      <Button label={t('sendLink')} onPress={send} busy={state === 'busy'} disabled={!email} />
    </Screen>
  )
}
