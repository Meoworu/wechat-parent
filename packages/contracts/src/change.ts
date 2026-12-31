import * as v from 'valibot'
import { CommandError, id, version, calendarDay } from './common'
import { activityGroups, type ActivityItem } from './activity'
import { minute, type Fact } from './notice'
import type { Command } from './commands'
import type { Task } from './task'
const value = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(120))
const patch = v.variant('field', [
  v.strictObject({ itemId: id, field: v.literal('date'), after: calendarDay }),
  v.strictObject({ itemId: id, field: v.literal('time'), after: minute }),
  v.strictObject({ itemId: id, field: v.literal('place'), after: value }),
  v.strictObject({ itemId: id, field: v.literal('title'), after: value }),
  v.strictObject({ itemId: v.union([id, v.literal('')]), field: v.literal('item'), after: value })
])
const scope = { familyId: id, copyId: id }
const decision = v.strictObject({ key: id, choice: v.picklist(['apply', 'keep']), taskId: v.optional(id) })
export const changeInputs = {
  'preparation.changeStatus': v.strictObject({ ...scope, originalOperationId: id }),
  'preparation.changePreview': v.union([
    v.strictObject({ ...scope, cancel: v.literal(true) }),
    v.strictObject({ ...scope, classRef: id }),
    v.strictObject({ ...scope, patches: v.pipe(v.array(patch), v.minLength(1), v.maxLength(30)) })
  ]),
  'preparation.confirmChange': v.strictObject({
    ...scope,
    reviewRef: id,
    operationId: id,
    expectedVersion: version,
    decisions: v.pipe(v.array(decision), v.maxLength(90))
  })
}
export type Patch = v.InferOutput<typeof patch>
export type ChangeDecision = v.InferOutput<typeof decision>
export type Line = {
  stableLineKey: string
  role: 'group' | 'check'
  groupKey: string
  index: number
  publicFact: Fact
  taskId?: string
  checkItemId?: string
}
export type Difference = {
  key: string
  adjust?: { taskId: string; itemId: string }
  before?: Fact
  after?: Fact
  current?: Fact
  conflict?: boolean
  completed?: boolean
  handoff?: boolean
  moving?: boolean
  targets?: { taskId: string; title: string }[]
}
export type ChangePreview = {
  cancel?: boolean
  reviewRef: string
  copyVersion: number
  mapVersion: number
  baseline: number
  targetRevision: number
  changes: Difference[]
  due: number
}
export type ChangeResult = { copyId: string; appliedRevision: number; changed: number; viewRevision: number }
declare module './commands' {
  interface Commands {
    'preparation.changeStatus': Command<
      v.InferOutput<(typeof changeInputs)['preparation.changeStatus']>,
      { recorded: boolean }
    >
    'preparation.changePreview': Command<
      v.InferOutput<(typeof changeInputs)['preparation.changePreview']>,
      ChangePreview
    >
    'preparation.confirmChange': Command<
      v.InferOutput<(typeof changeInputs)['preparation.confirmChange']>,
      ChangeResult
    >
  }
}
export function linesOf(title: string, items: ActivityItem[]): Line[] {
  return activityGroups(title, items).flatMap((g) =>
    [g.index, ...g.checks].map((i, n) => {
      const { title: label, kind, date, time, place } = items[i]
      return {
        stableLineKey: items[i].itemId ?? 'row-' + i,
        role: n ? ('check' as const) : ('group' as const),
        groupKey: items[g.index].itemId ?? 'row-' + g.index,
        index: i,
        publicFact: { kind, date, time, place, title: n ? label : g.title }
      }
    })
  )
}
export const lineKey = (l: Line) => l.role + '_' + l.stableLineKey
const facts = (f?: Fact) => JSON.stringify([f?.title, f?.kind, f?.date, f?.time, f?.place])
export function align(old: Line[], next: Line[], tasks: Task[] = []) {
  const changes: Difference[] = []
  for (const key of new Set([...old, ...next].map(lineKey))) {
    const a = old.find((l) => lineKey(l) === key),
      b = next.find((l) => lineKey(l) === key)
    const moving = !!a && !!b && a.groupKey !== b.groupKey
    if (!moving && facts(a?.publicFact) === facts(b?.publicFact)) continue
    const d: Difference = { key, before: a?.publicFact, after: b?.publicFact, moving }
    const task = tasks.find((t) => t.taskId === a?.taskId)
    if (task && a) {
      const check = task.checklist?.find((r) => r.itemId === a.checkItemId)
      d.current =
        a.role === 'check'
          ? check && { ...a.publicFact, title: check.title }
          : { ...task.sourceFacts, title: task.title, kind: task.sourceFacts?.kind ?? a.publicFact.kind }
      d.completed = task.done || !!check?.done
      d.conflict = moving || !d.current || facts(d.current) !== facts(d.before)
      d.handoff = !!task.handoffId
    } else if (a) d.conflict = true
    if (moving)
      d.targets = tasks
        .filter((t) => !t.done && !t.stopped && old.some((l) => l.role === 'group' && l.taskId === t.taskId))
        .map(({ taskId, title }) => ({ taskId, title }))
    changes.push(d)
  }
  return changes
}
export function patchLines(old: Line[], changes: Patch[], newKey: () => string) {
  const next = old.map((l) => ({ ...l, publicFact: { ...l.publicFact } }))
  for (const p of changes) {
    if (p.field === 'item' && !p.itemId) {
      const group = next.filter((l) => l.role === 'group' && l.publicFact.kind === 'meeting')
      if (group.length !== 1) throw new CommandError('REVIEW_REQUIRED')
      next.push({
        stableLineKey: newKey(),
        role: 'check',
        groupKey: group[0].groupKey,
        index: next.length,
        publicFact: { kind: 'item', title: p.after, date: group[0].publicFact.date }
      })
      continue
    }
    const row = next.find(
      (l) => l.stableLineKey === p.itemId && l.role === (p.field === 'item' ? 'check' : 'group')
    )
    if (!row) throw new CommandError('REVIEW_REQUIRED')
    if (p.field === 'item') {
      if (p.after !== '删除') throw new CommandError('INVALID_INPUT')
      next.splice(next.indexOf(row), 1)
    } else row.publicFact = { ...row.publicFact, [p.field]: p.after }
  }
  return next
}
export function appliedFact(d: Difference) {
  const { before, after, current } = d
  if (!before || !after || !current) return after
  return {
    ...after,
    title: before.title === after.title ? current.title : after.title,
    date: before.date === after.date ? current.date : after.date,
    time: before.time === after.time ? current.time : after.time,
    place: before.place === after.place ? current.place : after.place
  }
}
export function localLines(lines: Line[], tasks: Task[]) {
  return lines.map((l) => {
    const t = tasks.find((t) => t.taskId === l.taskId)
    if (!t || l.role !== 'group') return l
    const { date, time, place, kind } = t.sourceFacts ?? l.publicFact
    return { ...l, publicFact: { title: t.title, kind, date, time, place } }
  })
}
export function taskVersions(tasks: Task[]) {
  return tasks
    .map((t) => [
      t.taskId,
      t.version,
      t.detailsVersion,
      t.assignmentVersion,
      t.doneVersion,
      t.handoffVersion,
      t.checklist?.map((c) => [c.itemId, c.doneVersion])
    ])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
}
