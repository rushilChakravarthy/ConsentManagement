import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { shop } from '@/lib/shop'
import { Button, T } from '@/lib/ui'

/** The person comes back here from Consent Keeper. The shop's server turns the one-time code into the answer. */
export default function Return() {
  const { request_id, state, code } = useLocalSearchParams<Record<string, string>>(), [error, setError] = useState<string | null>(null), started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true // the code works once
    shop<{ choice: string }>('POST', '/consent/finish', { requestId: request_id, state, code }).then((r) => router.replace({ pathname: '/', params: { choice: r.choice } }), (e) => setError(e.message))
  }, [request_id, state, code])
  return <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: '#FBF4F7' }}><T size={20} bold center>{error ?? 'Getting your answer…'}</T>{error ? <Button label="Back to the shop" onPress={() => router.replace('/')} /> : null}</View>
}
