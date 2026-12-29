import { type ReactNode, useState } from 'react'
import { ActivityIndicator, Pressable, Text } from 'react-native'

export const C = { bg: '#FBF4F7', ink: '#2E0E1D', soft: '#6B4657', plum: '#7A1F4B', tint: '#F3DDE7', line: '#E5CBD7', good: '#1F6B3A' }
export const T = ({ children, size = 16, bold, color = C.ink, center, heading, strike }: { children: ReactNode; size?: number; bold?: boolean; color?: string; center?: boolean; heading?: boolean; strike?: boolean }) =>
  <Text {...(heading ? { role: 'heading' as const } : {})} style={{ fontSize: size, lineHeight: size * 1.45, fontWeight: bold ? '700' : '400', color, textAlign: center ? 'center' : 'auto', flexShrink: 1, textDecorationLine: strike ? 'line-through' : 'none' }}>{children}</Text>
export function Button({ label, onPress, busy, quiet, hint }: { label: string; onPress: () => void; busy?: boolean; quiet?: boolean; hint?: string }) {
  const [focus, setFocus] = useState(false)
  return (
    <Pressable role="button" accessibilityHint={hint} accessibilityState={{ busy: !!busy, disabled: !!busy }} disabled={busy} onPress={onPress} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      style={({ pressed }) => ({ minHeight: 48, borderRadius: 11, paddingHorizontal: 18, paddingVertical: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: quiet ? 'transparent' : C.plum, borderWidth: quiet ? 1.5 : 0, borderColor: C.plum, opacity: pressed ? 0.75 : 1, outlineWidth: focus ? 3 : 0, outlineColor: '#C77700', outlineStyle: 'solid', outlineOffset: 2 })}>
      {busy ? <ActivityIndicator color={quiet ? C.plum : '#fff'} /> : <T bold color={quiet ? C.plum : '#fff'} center>{label}</T>}
    </Pressable>
  )
}
