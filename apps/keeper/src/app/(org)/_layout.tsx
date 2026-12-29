import { Tabs } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useStore } from '@/lib/store'
import { Ic, type Icon, useColors } from '@/ui'

/** Organization screens are in English. Screens for individuals follow the chosen language. */
export default function OrgTabs() {
  const c = useColors(), inset = useSafeAreaInsets(), { role } = useStore(), auditor = role === 'auditor'
  const tab = (name: string, title: string, icon: Icon, hidden = false) => <Tabs.Screen name={name} options={{ title, ...(hidden ? { href: null } : {}), tabBarIcon: ({ color }) => <Ic name={icon} color={color as string} size={24} /> }} />
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: c.brand, tabBarInactiveTintColor: c.soft, tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line, height: 64 + inset.bottom, paddingTop: 4, paddingBottom: 6 + inset.bottom }, tabBarLabelStyle: { fontSize: 12 } }}>
      {tab('apps', 'Apps', 'apps')}{tab('purposes', 'Purposes', 'pricetags', auditor)}{tab('records', 'Records', 'search')}{tab('ledger', 'History', 'git-commit')}{tab('team', 'Account', 'person-circle')}
    </Tabs>
  )
}
