import type { Gap, Suggestion, Task, Trip, Line, Difference } from '@orange/contracts'
import { instant, depart } from './departure'
export function followGaps(tasks: Task[]): Gap[] {
  return tasks
    .filter((t) => !t.done && !t.stopped)
    .map((t) => {
      const needs: Gap['needs'] = ['unfinished']
      if (t.handoffId || t.assignmentState === 'proposed' || t.assignmentState === 'replan')
        needs.push('confirm')
      else if (!t.responsibleCaregiverId && !t.plannedCaregiverId) needs.push('assign')
      return { taskId: t.taskId, needs }
    })
}
export function eligible(t: Task, d: Suggestion, prior: Suggestion[]) {
  return (
    !t.done &&
    !t.stopped &&
    !t.handoffId &&
    !prior.some((p) => p.action === d.action) &&
    !t.checklist?.some(
      (c) =>
        c.itemId === 'prep_' + d.actionKey ||
        (c.privateNote && c.itemId.endsWith('_' + d.action + '_' + c.phase)) ||
        c.title === d.title
    )
  )
}
export function period(t: Task, trip: Trip | undefined, now: number) {
  const { date, time } = t.sourceFacts ?? {}
  if (!date || !time || t.stopped || t.done) return
  const midnight = instant(date, '00:00')
  const m = trip?.minutes
  const lead = m?.travel !== undefined && m.buffer !== undefined ? m.travel + m.buffer : 0
  const end = instant(date, time) - 60000 * lead
  if (now < midnight - 21600000 || now >= end) return
  return now < midnight
    ? { window: 'eve' as const, due: Math.min(midnight, end) }
    : { window: 'morning' as const, due: end }
}
export function affected(
  old: Line[],
  next: Line[],
  tasks: Task[],
  trip: Trip | undefined,
  now: number,
  prior: Suggestion[]
) {
  const changes: Difference[] = []
  for (const l of old) {
    if (l.role !== 'group' || l.publicFact.kind !== 'meeting') continue
    const f = next.find((n) => n.role === 'group' && n.stableLineKey === l.stableLineKey)?.publicFact
    if (!f?.date || !f.time || (f.date === l.publicFact.date && f.time === l.publicFact.time)) continue
    const t = tasks.find((t) => t.taskId === l.taskId)
    if (!t || t.done || t.stopped) continue
    const times = depart(f.date, f.time, trip?.minutes, now)
    for (const item of t.checklist ?? []) {
      if (!item.privateNote || !item.itemId.startsWith('prep_') || item.done) continue
      const action = (['wake', 'leave'] as const).find((a) => item.itemId.endsWith('_' + a + '_departure'))
      if (!action || prior.some((p) => p.action === action && p.state !== 'kept')) continue
      const at = times[action]
      const before = { kind: 'item' as const, title: item.title, date: item.date, time: item.time }
      changes.push({
        key: 'adjust_' + changes.length,
        before,
        after: at ? { ...before, ...at } : undefined,
        adjust: { taskId: t.taskId, itemId: item.itemId },
        handoff: !!t.handoffId,
        conflict: !!t.handoffId
      })
    }
  }
  return changes
}
