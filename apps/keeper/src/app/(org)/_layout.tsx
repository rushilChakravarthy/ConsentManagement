import { Tabs } from 'expo-router'
import { useStore } from '@/lib/store'
import { Ic, type Icon, useColors } from '@/ui'

/** Organization screens are in English. Screens for individuals follow the chosen language. */
export default function OrgTabs() {
  const c = useColors(), { role } = useStore(), auditor = role === 'auditor'
  const tab = (name: string, title: string, icon: Icon, hidden = false) => <Tabs.Screen name={name} options={{ title, ...(hidden ? { href: null } : {}), tabBarIcon: ({ color }) => <Ic name={icon} color={color as string} size={24} /> }} />
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: c.brand, tabBarInactiveTintColor: c.soft, tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line }, tabBarLabelStyle: { fontSize: 12 } }}>
      {tab('apps', 'Apps', 'apps')}{tab('purposes', 'Purposes', 'pricetags', auditor)}{tab('records', 'Records', 'search')}{tab('ledger', 'History', 'git-commit')}{tab('team', 'Account', 'person-circle')}
    </Tabs>
  )
}
