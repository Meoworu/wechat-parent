import type { Forecast, Trip, Suggestion } from '@orange/contracts'
import { available } from './availability'
export const instant = (date: string, time: string) => Date.parse(date + 'T' + time + ':00+08:00')
const point = (ms: number) => {
  const iso = new Date(ms + 28800000).toISOString()
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) }
}
export function depart(date: string, time: string, minutes: Trip['minutes'], now: number) {
  const { travel, buffer, ready } = minutes ?? {}
  if (travel === undefined || buffer === undefined) return {}
  const at = instant(date, time) - (travel + buffer) * 60000
  if (!Number.isFinite(at) || at <= now) return { late: true }
  const wakeAt = ready !== undefined ? at - ready * 60000 : undefined
  return {
    leave: point(at),
    wake: wakeAt && wakeAt > now ? point(wakeAt) : undefined,
    late: !!wakeAt && wakeAt <= now
  }
}
export function packing(rows: Forecast[], text: string) {
  const day = rows.find((r) => r.precision === 'day')
  const hours = rows.filter((r) => r.precision === 'hour')
  const out: Pick<Suggestion, 'action' | 'title' | 'reason'>[] = []
  const rain = hours.find((r) => /雨/.test(r.weather)) ?? (day && /雨/.test(day.weather) ? day : undefined)
  const supplied = /提供.{0,8}雨衣|自带雨衣|带好雨衣|无需.{0,4}雨具|禁.{0,5}雨具|带雨具/.test(text)
  if (rain && !supplied) {
    const prefix = rain.hour === undefined ? '当天' : rain.hour >= 12 ? '下午' : '上午'
    if (!/禁.{0,5}雨衣|不.{0,4}雨衣/.test(text))
      out.push({ action: 'rain', title: '放入轻便雨衣', reason: prefix + '可能有雨' })
    else if (!/禁.{0,5}伞|不.{0,4}伞/.test(text))
      out.push({ action: 'rain', title: '备好允许的雨具', reason: prefix + '可能有雨' })
  }
  const cool = hours.find(
    (r) =>
      r.hour !== undefined &&
      r.hour < 10 &&
      r.temperature !== undefined &&
      r.temperature < 15 &&
      day?.high !== undefined &&
      day.high > r.temperature + 3
  )
  if ((day?.dress ? /冷|凉|寒/.test(day.dress) : cool) && !/外套|禁止加衣/.test(text))
    out.push({
      action: 'coat',
      title: (/校服/.test(text) ? '在校服外' : '') + '加一件方便脱下的外套',
      reason: day?.dress ? '穿衣指数 · ' + day.dress : '早晨偏凉，白天回暖'
    })
  return out
}
export function conflicts(
  familyId: string,
  caregiverId: string,
  at: number,
  rows: { familyId: string; caregiverId: string; at: number; title: string }[]
) {
  return rows
    .filter(
      (r) =>
        !available(
          { familyId, caregiverId },
          [caregiverId],
          [at - 900000, at + 900000],
          [],
          [{ ...r, interval: [r.at - 900000, r.at + 900000] }]
        )
    )
    .map((r) => r.title)
}
export function travelSuggestions(
  trip: Trip,
  date: string,
  time: string,
  now: number,
  rows: Forecast[],
  text: string,
  childId?: string
) {
  const times = depart(date, time, trip.minutes, now)
  const decisions: Suggestion[] = []
  function add(
    action: Suggestion['action'],
    phase: Suggestion['phase'],
    title: string,
    reason: string,
    at?: { date: string; time?: string }
  ) {
    decisions.push({
      action,
      phase,
      title,
      reason,
      actionKey: [childId ?? 'all', action, phase].join('_'),
      ...at,
      state: 'kept'
    })
  }
  if (times.wake) add('wake', 'departure', '起床准备', '留出 ' + trip.minutes!.ready + ' 分钟', times.wake)
  if (times.leave)
    add(
      'leave',
      'departure',
      '出发',
      '路上 ' + trip.minutes!.travel + ' 分钟，另留 ' + trip.minutes!.buffer + ' 分钟',
      times.leave
    )
  const eve = instant(date, '00:00') - 86400000
  for (const item of packing(rows, text)) {
    const before = item.action === 'rain' && now < eve + 86400000
    add(item.action, before ? 'before' : 'departure', item.title, item.reason, {
      date: before ? point(eve).date : date
    })
  }
  return { decisions, late: times.late }
}
