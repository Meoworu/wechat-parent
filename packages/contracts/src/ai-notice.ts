import * as v from 'valibot'
import { draftRef } from './source'
import { calendarDay, version } from './common'
import { nonBlank } from './fields'
import { noticeSchema } from './notice'
import { isPrivate } from './public-list'

function safeText(value: string) {
  return value.length <= 80 && !isPrivate(value, []) &&
    !/住址|住宅|小区|单元|\d+[栋幢室]|(?:cloud|wxfile|file):|[\r\n]/i.test(value)
}

const fields = {
  notice: v.pipe(noticeSchema, v.check(({ title, items }) =>
    safeText(title) && items.length <= 30 && items.every(row =>
      safeText(row.title) && (!row.place || safeText(row.place)) &&
      (!row.candidates || new Set(row.candidates).size === row.candidates.length)))),
  dateHints: v.optional(v.pipe(v.array(v.strictObject({
    index: version, label: v.pipe(nonBlank, v.maxLength(20), v.check(safeText))
  })), v.maxLength(30)))
}

type Candidate = v.InferOutput<typeof fields.notice>
function validHints({ notice, dateHints = [] }: { notice: Candidate, dateHints?: { index: number }[] }) {
  return new Set(dateHints.map(h => h.index)).size === dateHints.length &&
    dateHints.every(({ index }) => !!notice.items[index] && !notice.items[index].date)
}
export const aiNoticeInput = v.pipe(v.strictObject(fields), v.check(x => validHints(x)))
export const aiNoticePayload = v.pipe(v.strictObject({
  ...fields, schemaVersion: v.literal(1), draftRef,
  createdAt: v.pipe(v.string(), v.isoTimestamp(), v.check(value =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) &&
    v.is(calendarDay, value.slice(0, 10)) && Number.isFinite(Date.parse(value))))
}), v.check(x => validHints(x)))
export type AiNoticePayload = v.InferOutput<typeof aiNoticePayload>
