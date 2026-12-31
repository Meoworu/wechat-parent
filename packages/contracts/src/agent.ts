import * as v from 'valibot'
import { id, scheduleTime, version } from './common'
import { nonBlank } from './fields'
import type { Command } from './commands'
import type { Task } from './task'

export const kinds = ['pickup', 'dropoff', 'clothing', 'items', 'receipt', 'homework'] as const
export const bands = ['morning', 'day', 'afternoon', 'evening', 'night'] as const
export const days = ['weekday', 'weekend'] as const
export const modes = ['suggest', 'fixed', 'habit'] as const
const scope = v.strictObject({
  childId: id,
  taskKind: v.picklist(kinds),
  dayKind: v.picklist(days),
  timeBand: v.picklist(bands)
})
export type Range = v.InferOutput<typeof scope>
export type AgentScope = Range & { familyId: string }
export type Mode = (typeof modes)[number]
export type Kind = Range['taskKind'] | 'other' | 'transport'
export const transport = (kind: Kind) => kind === 'pickup' || kind === 'dropoff' || kind === 'transport'
export const bandAt = (hour: number): Range['timeBand'] =>
  hour < 5 || hour >= 22
    ? 'night'
    : hour < 10
      ? 'morning'
      : hour < 14
        ? 'day'
        : hour < 18
          ? 'afternoon'
          : 'evening'
export const rangeKey = (s: Range) => JSON.stringify([s.childId, s.taskKind, s.dayKind, s.timeBand])
export type Reason =
  | 'NO_EVIDENCE'
  | 'LAST_SELECTED'
  | 'RECENT_THREE'
  | 'EXPLICIT_POLICY'
  | 'UNAVAILABLE'
  | 'NEEDS_REVIEW'
  | 'MANUAL_LOCK'
  | 'ALREADY_CLAIMED'
  | 'HANDOFF_ACTIVE'
export type Decision = {
  decision: 'none' | 'suggest' | 'assign' | 'propose' | 'keep'
  reason: Reason
  plannedCaregiverId?: string
  responsibleCaregiverId?: string
  confirmedCount: number
  requiresHandoverConfirmation: boolean
}
export type PreviewDecision = Decision & {
  persisted: false
  familyRevision: number
  scope?: Range
  label?: string
  avatar?: import('./avatar').AvatarValue
  canManage: boolean
}
export type Policy = { scope: Range; mode: Mode; caregiverId?: string; validUntil?: number }
export type Memory = {
  preferences?: import('./preparation').Preference[]
  revision: number
  autoEnabled: boolean
  learningPaused: boolean
  canManage: boolean
  policies: Policy[]
  records: {
    taskId: string
    scope: Range
    caregiverId: string
    confirmed: boolean
    observedAt: number
    canCorrect: boolean
  }[]
  unavailable: { startAt: number; endAt: number }[]
}
export type Assignment = Pick<
  Task,
  | 'plannedCaregiverId'
  | 'responsibleCaregiverId'
  | 'assignmentState'
  | 'assignmentSource'
  | 'assignmentVersion'
  | 'manualLock'
  | 'temporary'
  | 'handoffId'
  | 'handoffVersion'
>
const update = { familyId: id, expectedVersion: version, operationId: id }
const draft = v.strictObject({
  title: nonBlank,
  childId: v.optional(id),
  homeSchedule: v.optional(scheduleTime),
  pending: v.optional(v.boolean())
})
const stamp = v.pipe(v.number(), v.safeInteger(), v.minValue(0))
export const agentInputs = {
  'assignment.preview': v.union([
    v.strictObject({ familyId: id, draft }),
    v.strictObject({ familyId: id, taskId: id })
  ]),
  'assignment.confirm': v.strictObject({ ...update, taskId: id, caregiverId: id, offline: v.boolean() }),
  'assignment.undo': v.strictObject({ ...update, taskId: id }),
  'memory.explain': v.strictObject({ familyId: id }),
  'memory.correct': v.strictObject({ ...update, taskId: id }),
  'memory.forget': v.strictObject({ ...update, scope: v.optional(scope) }),
  'policy.set': v.strictObject({
    ...update,
    scope,
    mode: v.picklist(modes),
    caregiverId: v.optional(id),
    validUntil: v.optional(stamp)
  }),
  'availability.set': v.strictObject({ ...update, startAt: stamp, endAt: stamp, remove: v.optional(v.boolean()) }),
  'settings.update': v.strictObject({
    ...update,
    autoEnabled: v.optional(v.boolean()),
    learningPaused: v.optional(v.boolean())
  })
}
export type AgentDraft = v.InferOutput<typeof draft>
type AgentCommands = {
  [K in keyof typeof agentInputs]: Command<
    v.InferOutput<(typeof agentInputs)[K]>,
    K extends 'assignment.preview'
      ? PreviewDecision
      : K extends 'assignment.confirm' | 'assignment.undo'
        ? import('./task').Saved
        : K extends 'memory.explain'
          ? Memory
          : void
  >
}
declare module './commands' {
  interface Commands extends AgentCommands {}
}
