import { Tabs } from 'expo-router'
import { useStore } from '@/lib/store'
import { Ic, type Icon, useColors } from '@/ui'

export default function PersonTabs() {
  const { t } = useStore(), c = useColors()
  const tab = (name: string, title: string, icon: Icon) => <Tabs.Screen name={name} options={{ title, tabBarIcon: ({ color }) => <Ic name={icon} color={color as string} size={24} /> }} />
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: c.brand, tabBarInactiveTintColor: c.soft, tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line }, tabBarLabelStyle: { fontSize: 12 } }}>
      {tab('permissions', t('permissions'), 'shield-checkmark')}{tab('history', t('history'), 'list')}{tab('account', t('account'), 'person-circle')}
    </Tabs>
  )
}
