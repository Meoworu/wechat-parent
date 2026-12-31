import { calendarDay } from './common'
import { safeParse } from './fields'
function digits(n: string) {
  const digit = (c: string) => '零一二三四五六七八九'.indexOf(c)
  const [a, b] = n.split('十')
  return n.includes('十') ? (a ? digit(a) : 1) * 10 + (b ? digit(b) : 0) : Number([...n].map(digit).join(''))
}
export function normalizeClock(s: string) {
  return s
    .replace(/两点/g, '二点')
    .replace(/([零一二三四五六七八九十]{1,3})点/g, (_, n) => digits(n) + '点')
    .replace(/点([零一二三四五六七八九十]{1,3})/g, (_, n) => '点' + digits(n))
}
export function times(s: string) {
  s = normalizeClock(s)
  return [
    ...new Set(
      Array.from(
        s.matchAll(/(下午|晚上?|早上|上午)?\s*(\d{1,2})\s*(?:[:：](\d\d)|点(?:(\d{1,2})分?|半)?)/g),
        ([raw, period, h, m, min]) => {
          const hour = Number(h) + (/下午|晚/.test(period) && +h < 12 ? 12 : 0)
          return (
            String(hour).padStart(2, '0') +
            ':' +
            (m || min || (raw.endsWith('半') ? '30' : '00')).padStart(2, '0')
          )
        }
      ).filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))
    )
  ]
}
export function explicitDate(text: string, base: string) {
  const value = text.match(/(?:(\d{4})[年-])?(\d{1,2})[月-](\d{1,2})日?/)
  if (!value) return
  const suffix = '-' + value[2].padStart(2, '0') + '-' + value[3].padStart(2, '0')
  const year = Number(base.slice(0, 4))
  const full =
    (value[1] ??
      String(
        year + Number(String(year) + suffix < base && base.slice(5, 7) === '12' && Number(value[2]) === 1)
      )) + suffix
  return safeParse(calendarDay, full).success ? full : undefined
}
export function chatDays(text: string, base: string) {
  const start = new Date(base + 'T00:00:00Z')
  const result = new Set<string>()
  for (const [raw] of text
    .replace(/\s/g, '')
    .matchAll(
      /(?:(?:\d{4})[年-])?\d{1,2}[月-]\d{1,2}日?|(?:本|这|下)?(?:周|星期)[日一二三四五六天]|[今明后](?:天|早|晚)/g
    )) {
    const explicit = explicitDate(raw, base)
    if (explicit) {
      result.add(explicit)
      continue
    }
    const target = '日一二三四五六'.indexOf(raw.slice(-1).replace('天', '日'))
    const offset = /^[今明后]/.test(raw)
      ? '今明后'.indexOf(raw[0])
      : raw.startsWith('下')
        ? 7 + ((target + 6) % 7) - ((start.getUTCDay() + 6) % 7)
        : (target - start.getUTCDay() + 7) % 7
    if (!/\d/.test(raw)) result.add(new Date(+start + offset * 86400000).toISOString().slice(0, 10))
  }
  return [...result]
}

export function relativeMinutes(text: string) {
  const m = text.match(/(提前|推迟|延后|往后|往前)\s*([半两零一二三四五六七八九十\d]+)\s*(小时|分钟|分)/)
  if (!m) return
  const n = m[2] === '半' ? 0.5 : /^\d+$/.test(m[2]) ? Number(m[2]) : digits(m[2].replace('两', '二'))
  const amount = n * (m[3] === '小时' ? 60 : 1)
  if (Number.isInteger(amount) && amount > 0 && amount <= 1440)
    return /提前|往前/.test(m[1]) ? -amount : amount
}
