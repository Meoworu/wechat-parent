import * as v from 'valibot'
import { calendarDay, id, recordFields, scheduleTime, version, type ID } from './common'
import { nonBlank } from './fields'
import type { Command } from './commands'

const facts = v.strictObject({
  phase: v.optional(v.picklist(['before', 'departure', 'during', 'after'])),
  date: v.optional(calendarDay),
  kind: v.picklist(['meeting', 'deadline', 'item']),
  time: v.optional(v.pipe(v.string(), v.isoTime())),
  place: v.optional(nonBlank),
  privateNote: v.optional(v.boolean()),
  pending: v.optional(nonBlank)
})
const checkSchema = v.strictObject({
  itemId: id,
  title: nonBlank,
  done: v.boolean(),
  doneVersion: version,
  privateNote: v.boolean(),
  phase: facts.entries.phase,
  date: facts.entries.date,
  time: facts.entries.time
})
export type CheckItem = v.InferOutput<typeof checkSchema>
const editable = { title: nonBlank, homeSchedule: v.optional(scheduleTime), childId: v.optional(id) }
export const taskSchema = v.pipe(
  v.strictObject({
    ...recordFields,
    ...editable,
    checklist: v.optional(
      v.pipe(
        v.array(checkSchema),
        v.check((rows) => new Set(rows.map((r) => r.itemId)).size === rows.length)
      )
    ),
    taskId: id,
    order: version,
    localItemId: id,
    copyId: v.optional(id),
    sourceItemId: v.optional(id),
    sourceFacts: v.optional(facts),
    stopped: v.optional(v.boolean()),
    done: v.boolean(),
    doneVersion: version,
    handoffId: v.optional(id),
    handoffVersion: v.optional(version),
    plannedCaregiverId: v.optional(id),
    responsibleCaregiverId: v.optional(id),
    assignmentVersion: v.optional(version),
    detailsVersion: v.optional(version),
    assignmentState: v.optional(v.picklist(['unassigned', 'proposed', 'confirmed', 'replan'])),
    assignmentSource: v.optional(nonBlank),
    manualLock: v.optional(v.boolean()),
    temporary: v.optional(v.boolean())
  }),
  v.check((t) => (!t.sourceItemId || !!t.copyId) && (!t.sourceFacts || !!t.sourceItemId))
)
export type Task = v.InferOutput<typeof taskSchema>
export type ActivityTask = {
  state: 'cancelled' | 'left' | 'outdated' | 'current'
  date: string
  time: string
  place: string
  title: string
  description?: string
  canRemind: boolean
}
export const activityReason = (a?: ActivityTask) =>
  a ? { cancelled: '活动已取消', left: '不再参加', outdated: '安排待更新', current: '' }[a.state] : ''
export type TaskView = Readonly<
  Task & {
    activity?: ActivityTask
    help?: import('./handoff').HelpProgress
    requiresHandoff?: boolean
    assignmentConflict?: boolean
    singleChild?: boolean
    childName?: string
    childAvatar?: import('./avatar').AvatarValue
    caregiverLabel?: string
    caregiverAvatar?: import('./avatar').AvatarValue
    reviewSourceId?: string
  }
>
export const taskKey = (t: Pick<Task, 'familyId' | 'copyId' | 'localItemId'>) =>
  JSON.stringify([t.familyId, t.copyId ?? null, t.localItemId])
export const taskDate = (t: Task) => t.homeSchedule?.date ?? t.sourceFacts?.date
export const dayIndex = (t: Task) => [t.familyId, taskDate(t), t.order, t.taskId] as const

export const scopeSchema = v.strictObject({
  familyId: id,
  childId: v.optional(id),
  timezone: nonBlank,
  today: calendarDay
})
export type Scope = v.InferOutput<typeof scopeSchema>
export const sameScope = (a: Scope | undefined, b: Scope) =>
  a?.familyId === b.familyId && a.childId === b.childId && a.timezone === b.timezone && a.today === b.today
export type Group = { day: string; tasks: TaskView[] }
export type Schedule = {
  offers?: string[]
  children?: import('./membership').Child[]
  scope: Scope
  viewRevision: number
  groups: Group[]
  remaining: number
}
const write = { familyId: id, operationId: id }
const update = { ...write, taskId: id, expectedVersion: version }
export const inputs = {
  'session.open': v.strictObject({}),
  'family.select': v.strictObject(write),
  'operation.status': v.strictObject({ ...write, targetId: id }),
  'schedule.list': v.strictObject({
    familyId: id,
    childId: v.optional(id),
    knownScope: v.optional(scopeSchema),
    knownRevision: v.optional(version)
  }),
  'task.create': v.strictObject({
    ...write,
    ...editable,
    caregiverId: v.nullish(id),
    intent: v.optional(v.picklist(['firstChoice', 'once'])),
    localItemId: id,
    copyId: v.optional(id)
  }),
  'task.edit': v.pipe(
    v.strictObject({
      ...update,
      title: v.optional(nonBlank),
      childId: v.nullish(id),
      homeSchedule: v.nullish(scheduleTime)
    }),
    v.check((t) => t.title !== undefined || t.homeSchedule !== undefined || t.childId !== undefined)
  ),
  'assignment.choose': v.strictObject({
    ...update,
    caregiverId: v.nullable(id),
    intent: v.picklist(['once', 'firstChoice'])
  }),
  'task.check': v.strictObject({ ...update, itemId: id, done: v.boolean() }),
  'task.setDone': v.strictObject({ ...update, done: v.boolean() })
}
type Args<K extends keyof typeof inputs> = v.InferOutput<(typeof inputs)[K]>
export type Saved = { task: TaskView; viewRevision: number }
export type WriteAction =
  | 'task.check'
  | 'task.create'
  | 'task.edit'
  | 'task.setDone'
  | 'assignment.choose'
  | 'assignment.confirm'
  | 'assignment.undo'
declare module './commands' {
  interface Commands {
    'operation.status': Command<Args<'operation.status'>, Saved | null>
    'schedule.list': Command<Args<'schedule.list'>, Schedule | Pick<Schedule, 'scope' | 'viewRevision'>>
    'task.create': Command<Args<'task.create'>, Saved>
    'task.edit': Command<Args<'task.edit'>, Saved>
    'assignment.choose': Command<Args<'assignment.choose'>, Saved>
    'task.check': Command<Args<'task.check'>, Saved>
    'task.setDone': Command<Args<'task.setDone'>, Saved>
  }
}
