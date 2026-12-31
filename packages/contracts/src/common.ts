import * as v from 'valibot'
import { nonBlank } from './fields'

export const id = v.pipe(v.string(), v.regex(/^[a-zA-Z0-9_-]+$/))
export type ID = v.InferOutput<typeof id>
export const version = v.pipe(v.number(), v.safeInteger(), v.minValue(0))
export const recordFields = {
  familyId: id, version, updatedAt: v.pipe(v.string(), v.isoTimestamp())
}
// 仅可信调用上下文可构造账号映射。最近家庭是选择提示，每次进入仍须核验成员关系。
export const accountSchema = v.strictObject({
  actorId: id, appId: nonBlank, openId: nonBlank, recentFamilyId: v.optional(id)
})
export type Account = v.InferOutput<typeof accountSchema>
export const familySchema = v.strictObject({
  ...recordFields, ownerId: id, timezone: nonBlank, viewRevision: version
})
export type Family = v.InferOutput<typeof familySchema>
export const calendarDay = v.pipe(v.string(), v.isoDate(), v.check(value => {
  const time = Date.parse(value + 'T00:00:00Z')
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
}))
export const scheduleTime = v.variant('precision', [
  v.strictObject({ date: calendarDay, precision: v.literal('day') }),
  v.strictObject({ date: calendarDay, precision: v.literal('period'), period: nonBlank }),
  v.strictObject({ date: calendarDay, precision: v.literal('minute'), time: v.pipe(v.string(), v.isoTime()) })
])
export type ScheduleTime = v.InferOutput<typeof scheduleTime>
export const errorCode = v.picklist([
  'FORBIDDEN', 'STALE_VERSION', 'IDEMPOTENCY_CONFLICT', 'CHECK_STATUS', 'INVALID_INPUT',
  'LINK_UNAVAILABLE', 'MANUAL_AVAILABLE', 'REMINDER_UNAVAILABLE', 'REVIEW_REQUIRED',
  'OFFLINE', 'UNAVAILABLE', 'REQUEST_CHANGED', 'ALREADY_TAKEN'
])
export type ErrorCode = v.InferOutput<typeof errorCode>
export type Result<T> = { ok: true, data: T } | { ok: false, code: ErrorCode }
export class CommandError extends Error {
  constructor(readonly code: ErrorCode) { super(code) }
}
export function failure(error: unknown): Result<never> {
  return { ok: false, code: error instanceof CommandError ? error.code : 'UNAVAILABLE' }
}
