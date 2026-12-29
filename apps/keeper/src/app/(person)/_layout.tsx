import { Tabs } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useStore } from '@/lib/store'
import { Ic, type Icon, useColors } from '@/ui'

export default function PersonTabs() {
  const { t } = useStore(), c = useColors(), inset = useSafeAreaInsets()
  const tab = (name: string, title: string, icon: Icon) => <Tabs.Screen name={name} options={{ title, tabBarIcon: ({ color }) => <Ic name={icon} color={color as string} size={24} /> }} />
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: c.brand, tabBarInactiveTintColor: c.soft, tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line, height: 64 + inset.bottom, paddingTop: 4, paddingBottom: 6 + inset.bottom }, tabBarLabelStyle: { fontSize: 12 } }}>
      {tab('permissions', t('permissions'), 'shield-checkmark')}{tab('history', t('history'), 'list')}{tab('account', t('account'), 'person-circle')}
    </Tabs>
  )
}
