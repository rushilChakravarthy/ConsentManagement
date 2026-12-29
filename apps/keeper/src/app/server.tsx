import { router } from 'expo-router'
import { useState } from 'react'
import { connection } from '@/lib/api'
import { useStore } from '@/lib/store'
import { Button, Field, Screen } from '@/ui'

/** Lets a demonstration phone point at a laptop. Reached only while signed out, so a token never goes to a new server. */
export default function Server() {
  const { t } = useStore(), [url, setUrl] = useState(connection.server)
  return (
    <Screen>
      <Field label={t('server')} value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} inputMode="url" />
      <Button label={t('save')} disabled={!/^https?:\/\/[^\s/]+/.test(url.trim())} onPress={async () => { await connection.setServer(url); router.back() }} />
    </Screen>
  )
}
