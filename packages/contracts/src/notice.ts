import * as v from 'valibot'
import { calendarDay, id, version } from './common'
import { nonBlank } from './fields'
import type { Command } from './commands'

export const minute = v.pipe(v.string(), v.isoTime())
export const factFields = {
  title: nonBlank, kind: v.picklist(['meeting', 'deadline', 'item']),
  date: v.optional(calendarDay), time: v.optional(minute), place: v.optional(nonBlank),
  candidates: v.optional(v.pipe(v.array(minute), v.minLength(2)))
}
export const noConflict = (row: { time?: string, candidates?: string[] }) => !(row.time && row.candidates)
export const noticeItem = v.pipe(v.strictObject(factFields), v.check(x => noConflict(x)))
export type Fact = v.InferOutput<typeof noticeItem>
export function pending(row: Fact) {
  return [!row.date && '日期', !row.time && (row.kind !== 'item' || row.candidates) && '时间',
    row.kind === 'meeting' && !row.place && '地点'].filter(Boolean).join('、')
}
export const noticeSchema = v.strictObject({
  title: nonBlank, items: v.pipe(v.array(noticeItem), v.minLength(1))
})
export type Notice = v.InferOutput<typeof noticeSchema>
export const temporaryUpload = v.strictObject({
  uploadId: id, ownerId: id, objectRef: nonBlank, expiresAt: v.pipe(v.string(), v.isoTimestamp()),
  state: v.picklist(['prepared', 'deleting', 'retry']), attempts: version
})
export const noticeRequest = v.pipe(v.strictObject({
  text: v.string(), correction: v.optional(v.string()), photo: v.boolean(),
  date: calendarDay, timezone: nonBlank
}), v.check(x => !!(x.text.trim() || x.photo)))
declare module './commands' {
  interface Commands {
    'notice.parse': Command<v.InferOutput<typeof noticeRequest>, Notice>
  }
}
