import type { Forecast } from '@orange/contracts'
import { instant } from '@orange/family-agent'

type Mode = 'future' | 'hours'
type Row = Record<string, unknown>
const object = (v: unknown): Row => (v && typeof v === 'object' ? (v as Row) : {})
const list = (v: unknown): Row[] => (Array.isArray(v) ? v.map(object) : [])
const temperature = (v: unknown) => (typeof v === 'number' && v >= -70 && v <= 65 ? v : undefined)
const weather = (v: unknown) => (typeof v === 'string' && /^[一-龥]{1,16}$/.test(v) ? v : undefined)
const stamp = (v: unknown) => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d)?$/.test(v)) return NaN
  const at = Date.parse(v.replace(' ', 'T') + '+08:00')
  return Number.isFinite(at) && new Date(at + 28800000).toISOString().slice(0, 10) === v.slice(0, 10)
    ? at
    : NaN
}
export function forecast(input: unknown, area: string, date: string, type: Mode, now: number) {
  const rows: Forecast[] = []
  if (object(input).status !== 0) return rows
  const result = object(object(input).result)
  const hour = type === 'hours'
  const local = list(result[hour ? 'forecast_hours' : 'forecast']).filter((r) => String(r.adcode) === area)
  if (local.length !== 1) return rows
  const d = local[0],
    updatedAt = stamp(d.update_time)
  if (!Number.isFinite(updatedAt) || updatedAt > now || now - updatedAt > (hour ? 3 : 12) * 3600000)
    return rows
  const base = { source: '腾讯位置服务' as const, area, date, updatedAt }
  for (const x of list(d.infos)) {
    const info = object(hour ? x.info : x.day)
    const w = weather(info.weather)
    if (!w) continue
    if (hour) {
      const at = stamp(x.hour),
        t = temperature(info.temperature)
      if (
        t === undefined ||
        !Number.isFinite(at) ||
        at < now - 3600000 ||
        at > now + 86400000 ||
        String(x.hour).slice(0, 10) !== date
      )
        continue
      rows.push({
        ...base,
        precision: 'hour',
        hour: new Date(at + 28800000).getUTCHours(),
        weather: w,
        temperature: t
      })
    } else if (x.date === date) {
      const indices = list(list(d.indexes).find((v) => v.index_date === date)?.ids)
      const level = (name: string, valid: RegExp) => {
        const value = indices.find((i) => i.name === name)?.level
        if (typeof value === 'string' && valid.test(value)) return value
      }
      rows.push({
        ...base,
        precision: 'day',
        weather: w,
        night: weather(object(x.night).weather),
        high: temperature(info.temperature),
        dress: level('穿衣指数', /^(严寒|寒冷|较冷|冷|凉|较凉|舒适|温暖|较热|热|炎热)$/),
        uv: level('紫外线指数', /^(弱|最弱|较弱|中等|强|很强)$/)
      })
    }
  }
  return rows
}
type Request = { area: string; date: string; hours: boolean }
export type WeatherTool = (family: string, actor: string, wants: Request[]) => Promise<Forecast[]>
export function weatherTool(
  read: (area: string, type: Mode) => Promise<unknown>,
  clock: () => number = Date.now,
  limit = 8
): WeatherTool {
  const buckets = new Map<string, { minute: number; count: number }>()
  return async (family, actor, wants) => {
    const now = clock(),
      minute = Math.floor(now / 60000)
    const seen = new Set<string>(),
      calls: Promise<Forecast[]>[] = []
    for (const [k, row] of buckets) if (row.minute !== minute) buckets.delete(k)
    const quota = ['f' + family, 'a' + actor].map((k) => {
      if (!buckets.has(k)) buckets.set(k, { minute, count: 0 })
      return buckets.get(k)!
    })
    for (const { area, date, hours } of wants) {
      const delta = instant(date, '00:00') - now
      if (!/^[1-9]\d{5}$/.test(area) || !Number.isFinite(delta) || delta <= -86400000 || delta > 6 * 86400000)
        continue
      for (const mode of (hours ? ['future', 'hours'] : ['future']) as Mode[]) {
        if (seen.has(area + mode) || quota.some((q) => q.count >= limit)) continue
        seen.add(area + mode)
        quota.forEach((q) => q.count++)
        calls.push(
          Promise.resolve()
            .then(() => read(area, mode))
            .then((r) => forecast(r, area, date, mode, clock()))
            .catch(() => [])
        )
      }
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        Promise.all(calls).then((all) => all.flat()),
        new Promise<Forecast[]>((resolve) => {
          timer = setTimeout(() => resolve([]), 2000)
        })
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
}
export const tencentWeather = weatherTool(async (area, mode) => {
  const key = process.env.ORANGE_WEATHER_KEY
  if (!key || process.env.ORANGE_WEATHER !== 'approved') return
  const url = new URL('https://apis.map.qq.com/ws/weather/v1/')
  url.search = new URLSearchParams({
    key,
    adcode: area,
    type: mode,
    ...(mode === 'future' ? { get_md: '1', added_fields: 'index' } : {})
  }).toString()
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(1900) })
  if (!r.ok) return
  return r.json()
})
