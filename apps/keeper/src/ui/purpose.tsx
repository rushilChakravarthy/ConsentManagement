import type { Change, Purpose } from '@/lib/api'
import { useStore } from '@/lib/store'
import { nearest, say, sayData, type Key } from '@/lib/words'
import { Card, Facts, Ic, Row, T, useColors } from '.'

/** Text in the notice's own language, falling back to whatever the notice has. */
export const inLang = (text: Record<string, string>, lang: string) => text[lang] ?? text.en ?? Object.values(text)[0] ?? ''

function useWords(language?: string) {
  const { lang } = useStore(), l = nearest(language, lang)
  return { t: (k: Key, v?: Record<string, string | number>) => say(l, k, v), data: (c: string) => sayData(l, c) }
}
export function PurposeFacts({ p, language }: { p: Purpose; language?: string }) {
  const { t, data } = useWords(language)
  return <Facts items={[
    [t('uses'), p.dataTypes.map(data).join(', ')], [t('sharedWith'), p.recipients.join(', ')],
    [t('keptFor'), t('days', { n: p.retentionDays })], [t('lasts'), t('days', { n: p.consentDays })],
  ]} />
}
export function Changes({ list, titles, language }: { list: Change[]; titles?: Record<string, string>; language?: string }) {
  const { t, data } = useWords(language), c = useColors()
  if (!list.length) return null
  const line = (x: Change) => x.kind === 'new_data' ? t('new_data', { items: x.items.map(data).join(', ') }) : x.kind === 'new_recipient' ? t('new_recipient', { items: x.items.join(', ') })
    : x.kind === 'longer_retention' ? t('longer_retention', { a: x.items[0]!, b: x.items[1]! }) : t('new_purpose')
  return (
    <Card tone="warn">
      <Row><Ic name="alert-circle" color={c.warn} /><T kind="heading" color={c.warn}>{t('whatChanged')}</T></Row>
      {list.map((x, i) => <T key={i} color={c.warn}>{titles?.[x.purpose] ? `${titles[x.purpose]}. ` : ''}{line(x)}</T>)}
    </Card>
  )
}
