import * as v from 'valibot'
import { id, recordFields, scheduleTime, version } from './common'
import type { Command } from './commands'
import type { Task } from './task'

// 本地模拟家庭统一使用上海时区，存储和调度一律用毫秒。
export function taskInstant(task: Pick<Task, 'homeSchedule' | 'sourceFacts'>) {
  const facts = task.sourceFacts
  const value =
    task.homeSchedule ?? (!facts?.pending && { precision: 'minute', date: facts?.date, time: facts?.time })
  const parsed = v.safeParse(scheduleTime, value)
  if (!parsed.success || parsed.output.precision !== 'minute') return
  const { date, time } = parsed.output
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return
  return Date.parse(date + 'T' + time + ':00+08:00')
}
const templateKey = v.literal('once')
export const reminderSchema = v.strictObject({
  ...recordFields,
  reminderId: id,
  activityToken: v.optional(id),
  personalId: v.optional(id),
  taskId: id,
  actorId: id,
  membershipGeneration: version,
  assignmentVersion: version,
  taskAt: version,
  fireAt: version,
  templateKey,
  generation: version,
  state: v.picklist(['scheduled', 'sending', 'cancelled', 'accepted', 'failed', 'unknown']),
  attemptId: v.optional(id)
})
export type ReminderRecord = v.InferOutput<typeof reminderSchema>
export const dueIndex = (r: ReminderRecord) => [r.state, r.fireAt, r.reminderId] as const
const target = { familyId: id, taskId: id }
const update = { operationId: id, expectedVersion: version, generation: version }
const ref = <T extends v.ObjectEntries>(more: T) =>
  v.union([v.strictObject({ ...target, ...more }), v.strictObject({ personalId: id, ...more })])
export const reminderInputs = {
  'reminder.options': ref({}),
  'reminder.enable': ref({
    ...update,
    templateKey,
    fireAt: version,
    authorization: v.picklist(['accepted', 'denied', 'unknown'])
  }),
  'reminder.disable': ref(update)
}
export type ReminderOptions = {
  templateId?: string
  generation: number
  taskAt: number
  now: number
  version: number
  fireAt?: number
  state: ReminderRecord['state'] | 'off' | 'denied' | 'missing' | 'unauthorized'
}
type ReminderCommands = {
  [K in keyof typeof reminderInputs]: Command<v.InferOutput<(typeof reminderInputs)[K]>, ReminderOptions>
}
declare module './commands' {
  interface Commands extends ReminderCommands {}
}
