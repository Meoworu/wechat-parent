import { affected } from '../../../packages/family-agent/src/changes'
import {
  appliedFact,
  align,
  CommandError,
  lineKey,
  taskVersions,
  parse,
  taskSchema,
  type ChangeDecision,
  type ChangePreview,
  type Line,
  type Task
} from '@orange/contracts'
import { digest } from '../handoff/links'

export type Plan = {
  preview: ChangePreview
  version: string
  next: Line[]
  targetSnapshotId?: string
}
export function plan(
  lines: Line[],
  next: Line[],
  tasks: Task[],
  copyVersion: number,
  baseline: number,
  reviewRef: string,
  now: number,
  targetRevision = baseline,
  targetSnapshotId?: string,
  trip?: import('@orange/contracts').Trip,
  prior: import('@orange/contracts').Suggestion[] = [],
  cancel = false
): Plan {
  if (!lines.length) throw new CommandError('REVIEW_REQUIRED')
  const changes = align(lines, next, tasks).filter(
    (d) => !cancel || lines.some((l) => l.role === 'group' && lineKey(l) === d.key)
  )
  changes.push(...affected(lines, next, tasks, trip, now, prior))
  return {
    preview: {
      cancel,
      reviewRef,
      copyVersion,
      mapVersion: copyVersion,
      baseline,
      targetRevision,
      due: now + 600000,
      changes
    },
    version: digest(taskVersions(tasks)),
    next,
    targetSnapshotId
  }
}
export type ChangeRecord = Plan & {
  actorId: string
  familyId: string
  generation: number
  copyId: string
  done?: boolean
}
export function applyPlan(
  record: Plan,
  prior: Line[],
  tasks: Task[],
  decisions: ChangeDecision[],
  now: number,
  newTask: (line: Line) => Task
) {
  if (record.version !== digest(taskVersions(tasks))) throw new CommandError('STALE_VERSION')
  const { changes } = record.preview
  if (
    decisions.length !== changes.length ||
    changes.some((d) => decisions.filter((v) => v.key === d.key).length !== 1)
  )
    throw new CommandError('REVIEW_REQUIRED')
  const modified = new Set<string>()
  const next = record.next.map((l) => {
    const old = prior.find((p) => lineKey(p) === lineKey(l))
    return { ...l, taskId: old?.taskId, checkItemId: old?.checkItemId }
  })
  const changed = (t: Task) => {
    if (!modified.has(t.taskId)) {
      t.version++
      t.updatedAt = new Date(now).toISOString()
      t.detailsVersion = (t.detailsVersion ?? 0) + 1
      modified.add(t.taskId)
    }
  }
  if (record.preview.cancel && decisions.some((d) => d.choice !== 'apply'))
    throw new CommandError('REVIEW_REQUIRED')
  for (const d of changes) {
    if (!d.adjust || decisions.find((v) => v.key === d.key)?.choice !== 'apply') continue
    const t = tasks.find((t) => t.taskId === d.adjust!.taskId)
    const c = t?.checklist?.find((i) => i.itemId === d.adjust!.itemId)
    if (!t || !c?.privateNote || c.done || t.done) throw new CommandError('STALE_VERSION')
    if (d.after) {
      c.date = d.after.date
      c.time = d.after.time
    } else t.checklist = t.checklist!.filter((i) => i !== c)
    changed(t)
  }
  const removed = prior.filter((l) => !next.some((n) => lineKey(n) === lineKey(l)))
  for (const l of [...next, ...removed].sort(
    (a, b) => Number(a.role === 'check') - Number(b.role === 'check')
  )) {
    const key = lineKey(l),
      d = changes.find((x) => x.key === key)
    if (!d) continue
    const choice = decisions.find((v) => v.key === key)!
    if (choice.choice === 'keep' || d.completed) continue
    if (choice.taskId && (!d.moving || !d.targets?.some((t) => t.taskId === choice.taskId)))
      throw new CommandError('REVIEW_REQUIRED')
    const removing = !d.after
    const old = tasks.find((t) => t.taskId === l.taskId)
    if (l.role === 'group') {
      let task = old
      if (!task) {
        if (removing) continue
        task = newTask(l)
        tasks.push(task)
        l.taskId = task.taskId
      }
      if (task.done) continue
      if (removing) task.stopped = true
      else {
        const { title, kind, date, time, place } = appliedFact(d)!
        task.title = title
        task.sourceFacts = { ...task.sourceFacts, kind, date, time, place, pending: undefined }
      }
      changed(task)
    } else {
      const parent = next.find((p) => p.role === 'group' && p.groupKey === l.groupKey)
      const target = removing ? old : tasks.find((t) => t.taskId === (choice.taskId ?? parent?.taskId))
      if (!target || target.done || (target.stopped && !removing) || (d.moving && !choice.taskId))
        throw new CommandError('REVIEW_REQUIRED')
      const itemId = l.checkItemId ?? 'change_' + l.stableLineKey
      const check = old?.checklist?.find((i) => i.itemId === itemId)
      if (check?.done || check?.privateNote) continue
      if (old && check && (removing || target !== old)) {
        old.checklist = old.checklist?.filter((i) => i.itemId !== itemId)
        changed(old)
      }
      if (!removing) {
        if (check && old === target) check.title = l.publicFact.title
        else {
          if (target.checklist?.some((x) => x.itemId === itemId)) throw new CommandError('REVIEW_REQUIRED')
          ;(target.checklist ??= []).push({
            itemId,
            title: l.publicFact.title,
            done: false,
            doneVersion: 0,
            privateNote: false
          })
        }
        l.taskId = target.taskId
        l.checkItemId = itemId
        changed(target)
      }
    }
  }
  for (const t of tasks) if (modified.has(t.taskId)) parse(taskSchema, t)
  return { next, modified }
}
