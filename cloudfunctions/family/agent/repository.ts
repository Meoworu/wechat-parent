import { inspect } from '../activity/gate'
import { classify, rangeKey, transport, type AgentDraft, type Range, type Task } from '@orange/contracts'
import {
  controls,
  interval,
  scopeFor,
  type Rule,
  type Absence,
  type Observation,
  type Busy
} from '@orange/family-agent'
import { ensure, key, type Home, type Context } from '../core/cloudbase'
import type { Row } from '../tasks/commands'

export type Settings = {
  barrier?: number
  epoch: number
  scopes: Record<string, number>
  learningPaused: boolean
  autoEnabled: boolean
  learningVersion: number
}
export function settings(h: Home): Settings {
  return (h.agent ??= { epoch: 1, scopes: {}, learningPaused: false, autoEnabled: false, learningVersion: 1 })
}
export const generation = (h: Home, s: Range) => settings(h).scopes[rangeKey(s)] ?? 1
export const observationId = (family: string, id: string) => key('observation', family, id)
export type Entry = { id: string; kind: 'agent'; familyId: string; due?: number; state?: 'pending' } & (
  | {
      type: 'preference'
      value: import('@orange/contracts').Preference & { epoch: number; scopeEpoch: number }
    }
  | { type: 'observation'; value: Observation }
  | { type: 'policy'; value: Rule }
  | { type: 'absence'; value: Absence }
)
export function valid(h: Home, e: Entry, now: number) {
  if (e.kind !== 'agent' || e.familyId !== h.familyId || (e.due !== undefined && e.due <= now)) return false
  if (e.type === 'preference')
    return e.value.epoch === settings(h).epoch && h.roster.children.some((c) => c.childId === e.value.childId)
  const p = e.value
  if (
    p.caregiverId &&
    !h.roster.caregivers.some((c) => c.caregiverId === p.caregiverId && c.familyId === h.familyId)
  )
    return false
  if (!('scope' in p)) return p.familyId === h.familyId
  return (
    p.scope.familyId === h.familyId &&
    h.roster.children.some((c) => c.childId === p.scope.childId) &&
    p.epoch === settings(h).epoch &&
    p.scopeEpoch === generation(h, p.scope)
  )
}
export function schedule(h: Home, t: Task | AgentDraft) {
  if (t.childId) ensure(h.roster.children.some((c) => c.childId === t.childId))
  const fact = 'sourceFacts' in t ? t.sourceFacts : undefined
  const plan = t.homeSchedule
  const at = plan?.precision === 'minute' ? plan : !plan && fact?.kind !== 'deadline' ? fact : undefined
  const scheduledAt = at?.date && at.time ? Date.parse(at.date + 'T' + at.time + ':00+08:00') : undefined
  const input = {
    ...t,
    familyId: h.familyId,
    taskKind: classify(t.title),
    scheduledAt,
    pending: !!fact?.pending || !!('pending' in t && t.pending)
  }
  return {
    input,
    scope: scopeFor(
      input,
      h.roster.children.map((c) => c.childId)
    )
  }
}
export type Snapshot = { revision: number; entries: Entry[]; busy: (Busy & { taskId: string })[] }
export function occupy(busy: Snapshot['busy'], t: Task) {
  const caregiverId = t.responsibleCaregiverId ?? t.plannedCaregiverId
  if (!caregiverId || t.done || !transport(classify(t.title))) return
  const at = t.homeSchedule?.precision === 'minute' ? t.homeSchedule : t.sourceFacts
  if (at?.date && at.time)
    busy.push({
      familyId: t.familyId,
      caregiverId,
      taskId: t.taskId,
      interval: interval(Date.parse(at.date + 'T' + at.time + ':00+08:00'))
    })
}
// 只在事务外取候选。最终读写须再次验成员及版本，不能把预读当作授权。
export async function snapshot(ctx: Context, familyId: string, tasks = true): Promise<Snapshot> {
  const h = await ctx.db.run((tx) => ctx.access(tx, familyId))
  const [entries, rows] = await Promise.all([
    ctx.db.query<Entry>({ familyId, kind: 'agent' }),
    tasks ? ctx.db.query<Row>({ familyId, kind: 'task' }) : []
  ])
  const busy: Snapshot['busy'] = []
  for (const row of rows)
    if (row.task.familyId === familyId) {
      if (row.activityId) {
        const g = await ctx.db.run((tx) =>
          inspect({ key }, tx, row.activityId!, row.task.taskId, ctx.actorId, h)
        )
        if (g.view.state !== 'current') continue
      }
      occupy(busy, row.task)
    }
  return { revision: h.agentRevision, entries, busy }
}
export function candidates(h: Home, snapshot: Snapshot, now: number) {
  const policies: Rule[] = [],
    observations: Observation[] = [],
    unavailable: Absence[] = []
  for (const e of snapshot.entries) {
    if (!valid(h, e, now)) continue
    if (e.type === 'policy') policies.push(e.value)
    if (e.type === 'observation') observations.push(e.value)
    if (e.type === 'absence') unavailable.push(e.value)
  }
  const control = { ...controls(h.familyId), ...settings(h), revision: h.agentRevision }
  if (process.env.ORANGE_AUTO === 'off') control.autoEnabled = false
  return {
    policies,
    observations,
    unavailable,
    controls: control,
    now,
    children: h.roster.children.map((c) => c.childId),
    caregivers: h.roster.caregivers.map((c) => c.caregiverId)
  }
}
