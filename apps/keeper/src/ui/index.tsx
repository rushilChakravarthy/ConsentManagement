import Ionicons from '@expo/vector-icons/Ionicons'
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, type TextInputProps, useColorScheme, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { State } from '@/lib/api'
import { useStore } from '@/lib/store'

const light = { bg: '#EEF3F0', card: '#FFFFFF', ink: '#10291F', soft: '#486157', line: '#CBD8D1', brand: '#0B5D47', onBrand: '#FFFFFF', tint: '#DCEBE4', bad: '#9C2A1C', badTint: '#FBE9E5', warn: '#754100', warnTint: '#FDF0D8', focus: '#B35C00' }
const dark: typeof light = { bg: '#0C1613', card: '#16241F', ink: '#EAF3EF', soft: '#A7BDB4', line: '#33483F', brand: '#7FD6B6', onBrand: '#06231A', tint: '#1E382F', bad: '#FFB1A3', badTint: '#3B1B16', warn: '#FFCF8A', warnTint: '#372710', focus: '#FFB454' }
export const useColors = () => (useColorScheme() === 'dark' ? dark : light)
export type Icon = keyof typeof Ionicons.glyphMap

/** Shows clearly where a connected keyboard is. */
function useFocusRing() {
  const c = useColors(), [on, setOn] = useState(false)
  return { ring: { outlineWidth: on ? 3 : 0, outlineColor: c.focus, outlineStyle: 'solid' as const, outlineOffset: 2 }, focusProps: { onFocus: () => setOn(true), onBlur: () => setOn(false) } }
}

/** In a browser, Space must work on switches, checkboxes and choices too. Phones already do this. */
const onSpace = (go: () => void): object => (Platform.OS === 'web' ? { onKeyDown: (e: any) => { if (e.key === ' ') { e.preventDefault(); go() } } } : {})

export function T({ children, kind = 'body', color, center, ...p }: { children: ReactNode; kind?: 'title' | 'heading' | 'body' | 'strong' | 'small' | 'mono'; color?: string; center?: boolean; numberOfLines?: number; selectable?: boolean }) {
  const c = useColors()
  const s = {
    title: { fontSize: 27, lineHeight: 36, fontWeight: '700' as const }, heading: { fontSize: 19, lineHeight: 27, fontWeight: '700' as const }, body: { fontSize: 16, lineHeight: 25 },
    strong: { fontSize: 16, lineHeight: 25, fontWeight: '600' as const }, small: { fontSize: 14, lineHeight: 21 }, mono: { fontSize: 13, lineHeight: 20, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  }[kind]
  const heading = kind === 'title' || kind === 'heading'
  return <Text {...p} {...(heading ? { role: 'heading' as const, 'aria-level': kind === 'title' ? 1 : 2 } : {})} style={[{ color: color ?? (kind === 'small' ? c.soft : c.ink), textAlign: center ? 'center' : 'auto', flexShrink: 1 }, s]}>{children}</Text>
}

export function Screen({ children, footer, onRefresh, refreshing, top }: { children: ReactNode; footer?: ReactNode; onRefresh?: () => void; refreshing?: boolean; top?: boolean }) {
  const c = useColors(), inset = useSafeAreaInsets()
  const width = { width: '100%' as const, maxWidth: 640, alignSelf: 'center' as const }
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" refreshControl={onRefresh && Platform.OS !== 'web' ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.brand} colors={[c.brand]} /> : undefined}
        contentContainerStyle={[width, { padding: 16, gap: 14, paddingTop: 16 + (top ? inset.top : 0), paddingBottom: 32 + (footer ? 0 : inset.bottom) }]}>{children}</ScrollView>
      {footer ? <View style={{ backgroundColor: c.card, borderTopWidth: 1, borderColor: c.line }}><View style={[width, { padding: 16, gap: 10, paddingBottom: 14 + inset.bottom }]}>{footer}</View></View> : null}
    </KeyboardAvoidingView>
  )
}
export function Card({ children, tone }: { children: ReactNode; tone?: 'warn' | 'bad' | 'tint' }) {
  const c = useColors()
  const bg = tone === 'warn' ? c.warnTint : tone === 'bad' ? c.badTint : tone === 'tint' ? c.tint : c.card
  return <View style={{ backgroundColor: bg, borderRadius: 16, padding: 16, gap: 10, borderWidth: tone ? 0 : 1, borderColor: c.line }}>{children}</View>
}
export const Row = ({ children, wrap, between }: { children: ReactNode; wrap?: boolean; between?: boolean }) =>
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: wrap ? 'wrap' : 'nowrap', justifyContent: between ? 'space-between' : 'flex-start' }}>{children}</View>
export const Grow = ({ children }: { children: ReactNode }) => <View style={{ flex: 1, gap: 2, minWidth: 0 }}>{children}</View>
export const Line = () => <View style={{ height: 1, backgroundColor: useColors().line }} />
export const Ic = ({ name, color, size = 20 }: { name: Icon; color?: string; size?: number }) => { const c = useColors(); return <Ionicons name={name} size={size} color={color ?? c.soft} aria-hidden /> }

export function Button({ label, onPress, kind = 'main', busy, disabled, icon, hint, fit, takeFocus }: { label: string; onPress: () => void; /** Moves the keyboard and screen reader here when it appears. */ takeFocus?: boolean; kind?: 'main' | 'quiet' | 'danger' | 'plain'; busy?: boolean; disabled?: boolean; icon?: Icon; hint?: string; fit?: boolean }) {
  const c = useColors(), { ring, focusProps } = useFocusRing()
  const ref = useRef<ComponentRef<typeof View>>(null), off = !!disabled || !!busy
  useEffect(() => { if (off) focusProps.onBlur() }, [off])
  useEffect(() => {
    if (!takeFocus) return
    const timer = setTimeout(() => { if (!ref.current) return; if (Platform.OS === 'web') ref.current.focus(); else AccessibilityInfo.sendAccessibilityEvent(ref.current as never, 'focus') }, 100)
    return () => clearTimeout(timer)
  }, [takeFocus])
  const bg = kind === 'main' ? c.brand : kind === 'danger' ? c.bad : 'transparent', ink = kind === 'main' ? c.onBrand : kind === 'danger' ? c.card : c.brand
  return (
    <Pressable ref={ref} role="button" accessibilityHint={hint} accessibilityState={{ busy: !!busy, disabled: !!disabled || !!busy }} disabled={disabled || busy} onPress={onPress} {...focusProps}
      style={({ pressed }) => [{ minHeight: 50, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', alignSelf: fit ? 'flex-start' : 'stretch', backgroundColor: bg, borderWidth: kind === 'quiet' ? 1.5 : 0, borderColor: c.brand, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 }, ring]}>
      {busy ? <ActivityIndicator color={ink} /> : icon ? <Ic name={icon} color={ink} /> : null}
      <Text style={{ color: ink, fontSize: 16, lineHeight: 24, fontWeight: '600', textAlign: 'center', flexShrink: 1 }}>{label}</Text>
    </Pressable>
  )
}
/** A whole row that opens another screen. */
export function LinkRow({ title, text, onPress, end, icon }: { title: string; text?: string; onPress: () => void; end?: ReactNode; icon?: Icon }) {
  const c = useColors(), { ring, focusProps } = useFocusRing()
  return (
    <Pressable role="button" onPress={onPress} {...focusProps} style={({ pressed }) => [{ minHeight: 64, backgroundColor: pressed ? c.tint : c.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: c.line }, ring]}>
      <Row>{icon ? <Ic name={icon} color={c.brand} size={22} /> : null}<Grow><T kind="strong">{title}</T>{text ? <T kind="small">{text}</T> : null}</Grow>{end}<Ic name="chevron-forward" /></Row>
    </Pressable>
  )
}

export function Field({ label, hint, error, multiline, ...p }: TextInputProps & { label: string; hint?: string; error?: string | null }) {
  const c = useColors(), [on, setOn] = useState(false)
  return (
    <View style={{ gap: 6 }}>
      <T kind="strong">{label}</T>
      {hint ? <T kind="small">{hint}</T> : null}
      <TextInput accessibilityLabel={label} accessibilityHint={error ?? hint} placeholderTextColor={c.soft} multiline={multiline} {...p} onFocus={() => setOn(true)} onBlur={() => setOn(false)}
        style={{ minHeight: multiline ? 110 : 50, textAlignVertical: multiline ? 'top' : 'center', borderWidth: on ? 2 : 1, borderColor: error ? c.bad : on ? c.brand : c.soft, margin: on ? 0 : 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16, lineHeight: 24, color: c.ink, backgroundColor: c.card, outlineWidth: 0 }} />
      {error ? <T kind="small" color={c.bad}>{error}</T> : null}
    </View>
  )
}

/** A yes/no switch. The word and the shape both change, so it does not depend on colour. */
export function Toggle({ label, value, onChange, on, off }: { label: string; value: boolean; onChange: (v: boolean) => void; on: string; off: string }) {
  const c = useColors(), { ring, focusProps } = useFocusRing()
  return (
    <Pressable role="switch" aria-checked={value} accessibilityState={{ checked: value }} accessibilityLabel={label} onPress={() => onChange(!value)} {...onSpace(() => onChange(!value))} {...focusProps}
      style={[{ minHeight: 54, borderRadius: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, backgroundColor: value ? c.brand : c.bg, borderWidth: 1.5, borderColor: value ? c.brand : c.soft }, ring]}>
      <Text style={{ fontSize: 16, lineHeight: 24, fontWeight: '600', color: value ? c.onBrand : c.ink }}>{value ? on : off}</Text>
      <View style={{ width: 50, height: 30, borderRadius: 15, padding: 3, backgroundColor: value ? c.onBrand : c.soft, alignItems: value ? 'flex-end' : 'flex-start' }}>
        <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: value ? c.brand : c.card, alignItems: 'center', justifyContent: 'center' }}><Ic name={value ? 'checkmark' : 'close'} size={16} color={value ? c.onBrand : c.soft} /></View>
      </View>
    </Pressable>
  )
}
export function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const c = useColors(), { ring, focusProps } = useFocusRing()
  return (
    <Pressable role="checkbox" aria-checked={value} accessibilityState={{ checked: value }} accessibilityLabel={label} onPress={() => onChange(!value)} {...onSpace(() => onChange(!value))} {...focusProps} style={[{ minHeight: 48, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 12 }, ring]}>
      <Ic name={value ? 'checkbox' : 'square-outline'} size={26} color={value ? c.brand : c.soft} /><Grow><T>{label}</T></Grow>
    </Pressable>
  )
}
export function Choice<V extends string>({ label, options, value, onChange }: { label: string; options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <View role="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((o) => <Chip key={o.value} label={o.label} on={o.value === value} onPress={() => onChange(o.value)} />)}
    </View>
  )
}
function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const c = useColors(), { ring, focusProps } = useFocusRing()
  return (
    <Pressable role="radio" aria-checked={on} accessibilityState={{ checked: on }} onPress={onPress} {...onSpace(onPress)} {...focusProps}
      style={[{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 24, borderWidth: 1.5, borderColor: on ? c.brand : c.line, backgroundColor: on ? c.brand : c.card }, ring]}>
      <Text style={{ color: on ? c.onBrand : c.ink, fontSize: 15, lineHeight: 23, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  )
}

const STATE_ICON: Record<State | 'waiting', Icon> = { granted: 'checkmark-circle', declined: 'close-circle', withdrawn: 'remove-circle', expired: 'time', renewal_required: 'alert-circle', requested: 'help-circle', waiting: 'cloud-offline' }
export function StateTag({ state }: { state: State | 'waiting' }) {
  const c = useColors(), { t } = useStore()
  const warn = state === 'renewal_required' || state === 'waiting', ink = state === 'granted' ? c.brand : warn ? c.warn : c.soft
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', borderRadius: 14, paddingLeft: 7, paddingRight: 11, paddingVertical: 3, backgroundColor: state === 'granted' ? c.tint : warn ? c.warnTint : c.bg }}>
      <Ic name={STATE_ICON[state]} size={17} color={ink} /><Text style={{ color: ink, fontSize: 14, lineHeight: 21, fontWeight: '600' }}>{t(state)}</Text>
    </View>
  )
}
export function Facts({ items }: { items: [string, string][] }) {
  const c = useColors()
  return <View style={{ gap: 6 }}>{items.filter(([, v]) => v).map(([k, v]) => <View key={k} accessible accessibilityLabel={`${k}: ${v}`} style={{ flexDirection: 'row', gap: 12 }}><View style={{ width: 112 }}><T kind="small">{k}</T></View><Grow><T kind="small" color={c.ink}>{v}</T></Grow></View>)}</View>
}
export function Problem({ error, retry }: { error: unknown; retry?: () => void }) {
  const { problem, t } = useStore(), c = useColors()
  if (!error) return null
  return <View role="alert" accessibilityLiveRegion="assertive"><Card tone="bad"><Row><Ic name="alert-circle" color={c.bad} /><Grow><T color={c.bad}>{problem(error)}</T></Grow></Row>{retry ? <Button kind="quiet" label={t('retry')} onPress={retry} /> : null}</Card></View>
}
export function Loading() {
  const c = useColors(), { t } = useStore()
  return <View style={{ padding: 40 }} accessible accessibilityLabel={t('working')}><ActivityIndicator size="large" color={c.brand} /></View>
}
export function Empty({ icon, title, text }: { icon: Icon; title: string; text: string }) {
  const c = useColors()
  return <View style={{ alignItems: 'center', gap: 10, paddingVertical: 48, paddingHorizontal: 16 }}><Ic name={icon} size={44} color={c.brand} /><T kind="heading" center>{title}</T><T center color={c.soft}>{text}</T></View>
}
/** Always present, so screen readers notice when its text changes. */
export function Announcer() {
  const { message } = useStore(), c = useColors(), inset = useSafeAreaInsets()
  return (
    <View role="status" aria-live="polite" accessibilityLiveRegion="polite" pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, top: inset.top + 8, alignItems: 'center' }}>
      {message ? <View style={{ backgroundColor: c.ink, borderRadius: 14, paddingHorizontal: 18, paddingVertical: 12, maxWidth: 600 }}><T color={c.bg}>{message}</T></View> : null}
    </View>
  )
}
