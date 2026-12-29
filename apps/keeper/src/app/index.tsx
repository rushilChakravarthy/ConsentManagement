import { Redirect } from 'expo-router'
import { useStore } from '@/lib/store'

export default function Start() {
  const { role } = useStore()
  return <Redirect href={role === 'person' ? '/permissions' : role ? '/apps' : '/sign-in'} />
}
