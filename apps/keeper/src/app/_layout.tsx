import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { useColorScheme } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { StoreProvider, useStore } from '@/lib/store'
import { Announcer, useColors } from '@/ui'

void SplashScreen.preventAutoHideAsync()

function Screens() {
  const { ready, role, t } = useStore(), c = useColors(), base = useColorScheme() === 'dark' ? DarkTheme : DefaultTheme
  useEffect(() => { if (ready) void SplashScreen.hideAsync() }, [ready])
  if (!ready) return null
  return (
    <ThemeProvider value={{ ...base, colors: { ...base.colors, background: c.bg, card: c.card, text: c.ink, border: c.line, primary: c.brand } }}>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerTintColor: c.brand, headerTitleStyle: { color: c.ink }, headerShadowVisible: false, headerStyle: { backgroundColor: c.bg }, headerBackTitle: t('back'), title: '' }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="sign-up" options={{ title: t('signUp') }} />
        <Stack.Screen name="forgot" options={{ title: t('forgot') }} />
        <Stack.Screen name="reset" options={{ title: t('newPassword') }} />
        <Stack.Screen name="server" options={{ title: t('server') }} />
        <Stack.Screen name="r/[id]" options={{ headerShown: false }} />
        <Stack.Protected guard={role === 'person'}>
          <Stack.Screen name="(person)" options={{ headerShown: false, title: t('permissions') }} />
          <Stack.Screen name="permission/[id]" options={{ title: t('details') }} />
        </Stack.Protected>
        <Stack.Protected guard={role === 'admin' || role === 'auditor'}>
          <Stack.Screen name="(org)" options={{ headerShown: false, title: 'Organization' }} />
          <Stack.Screen name="app/[id]" options={{ title: 'App' }} />
          <Stack.Screen name="notice/[id]" options={{ title: 'Privacy notice' }} />
          <Stack.Screen name="purpose/[id]" options={{ title: 'Purpose' }} />
          <Stack.Screen name="record/[id]" options={{ title: 'Consent record' }} />
        </Stack.Protected>
      </Stack>
      <Announcer />
    </ThemeProvider>
  )
}
export default function Layout() {
  return <SafeAreaProvider><StoreProvider><Screens /></StoreProvider></SafeAreaProvider>
}
