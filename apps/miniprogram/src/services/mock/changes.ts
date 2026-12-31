import { eligible, period, followGaps } from '../../../../../packages/family-agent/src/changes'
import { digest } from '../../../../../cloudfunctions/family/handoff/links'
import { taskVersions, suggestionCheck, type FollowResult, type Suggestion } from '@orange/contracts'
import {
  localLines,
  CommandError,
  linesOf,
  patchLines,
  requireVersion,
  type Handlers,
  type Task
} from '@orange/contracts'
import { plan, applyPlan, type ChangeRecord } from '../../../../../cloudfunctions/family/copies/map'
import { newId } from '../write'
import { reconcile } from './handoff'
import type { Runtime } from './runtime'
import type { Store, Database } from './store'

export function load(db: Database, family: string, id: string) {
  const copy = db.copies.find((c) => c.copyId === id && c.familyId === family && c.state === 'ready')
  if (!copy || copy.cancelled) throw new CommandError('FORBIDDEN')
  const tasks = db.tasks.filter((t) => t.familyId === family && t.copyId === id && !t.stopped)
  if (tasks.some((t) => db.activityTasks?.[t.taskId])) throw new CommandError('REVIEW_REQUIRED')
  if (copy.lines) return { copy, tasks, lines: copy.lines }
  const first = copy.snapshotId ? db.cards.find((c) => c.snapshotId === copy.snapshotId) : undefined
  const source = db.sources.find((s) => s.sourceId === copy.sourceId && s.revision === copy.sourceRevision)
  const rows = first?.stableKeys
    ? first.publicItems.map((f, i) => ({ ...f, itemId: first.stableKeys![i] }))
    : !copy.snapshotId && source?.reviewedItems
  if (!rows) throw new CommandError('REVIEW_REQUIRED')
  const lines = linesOf(first?.title ?? source?.title ?? '', rows)
  for (const l of lines) {
    const g = lines.find((r) => r.groupKey === l.groupKey && r.role === 'group')!
    const t = tasks.find((t) => t.localItemId === (first ? 'row-' + g.index : g.groupKey))
    if (!t) throw new CommandError('REVIEW_REQUIRED')
    l.taskId = t.taskId
    if (l.role === 'check') l.checkItemId = first ? 'row-' + l.index : l.stableLineKey
  }
  return { copy, tasks, lines }
}
function check(db: Database, rt: Runtime, x: { familyId: string; copyId: string }): FollowResult {
  rt.session(x.familyId)
  const found = db.copies.find((c) => c.copyId === x.copyId && c.familyId === x.familyId)
  if (found?.cancelled)
    return { revision: found.version, state: 'cancelled', pending: [], targets: [], gaps: [] }
  const { copy, tasks, lines } = load(db, x.familyId, x.copyId)
  const targets = lines.flatMap((l) =>
    l.role === 'group' && l.taskId ? [{ taskId: l.taskId, itemId: l.stableLineKey }] : []
  )
  const result: FollowResult = { targets, revision: copy.version, state: 'outside', pending: [], gaps: [] }
  const t = tasks.find((t) => t.sourceFacts?.kind === 'meeting' && !t.done)
  if (!t || !rt.agentAvailable) return result
  const trip = db.trips?.[t.taskId] ?? copy.preparation?.trip
  const p = period(t, trip, rt.now().getTime())
  if (!p) return result
  result.window = p.window
  result.gaps = followGaps(tasks)
  result.state = trip?.area && !rt.eveRain ? 'failed' : 'done'
  if (rt.eveRain && x.copyId === 'spring') {
    const phase = p.window === 'eve' ? 'before' : 'departure'
    const rain: Suggestion = {
      phase,
      action: 'rain',
      state: 'kept',
      actionKey: (t.childId ?? 'all') + '_rain_' + phase,
      title: '放入轻便雨衣',
      reason: '模拟预报有雨'
    }
    if (eligible(t, rain, [...(copy.preparation?.decisions ?? []), ...(copy.followDecisions ?? [])]))
      result.pending.push(rain)
  }
  result.digest = digest([p.window, result.pending, taskVersions(tasks)])
  return result
}
export function mockChanges(store: Store, rt: Runtime): Partial<Handlers> {
  const reviews = new Map<string, ChangeRecord>()
  return {
    'preparation.changeStatus': (x) =>
      rt.run(() => {
        const m = rt.session(x.familyId)
        const r =
          store.data.confirmedChanges?.[
            digest([m.actorId, m.familyId, m.membershipGeneration, x.originalOperationId])
          ]
        return { recorded: !!r && r.copyId === x.copyId && r.due > rt.now().getTime() }
      }),
    'preparation.check': (x) => rt.run(() => check(store.data, rt, x)),
    'preparation.resolve': (x) =>
      store.write(rt, 'preparation.resolve', x, (db) => {
        const r = check(db, rt, x),
          d = r.pending.find((d) => d.actionKey === x.actionKey)
        if (!d || r.digest !== x.digest || x.expectedVersion !== r.revision)
          throw new CommandError('STALE_VERSION')
        const { copy, tasks } = load(db, x.familyId, x.copyId)
        const t = tasks.find((t) => t.sourceFacts?.kind === 'meeting' && !t.done)!
        if (x.choice === 'apply') {
          ;(t.checklist ??= []).push(suggestionCheck(d))
          t.version++
        } else d.state = 'ignored'
        ;(copy.followDecisions ??= []).push(d)
      }),
    'preparation.changePreview': (x) =>
      rt.run(() => {
        const { actorId, membershipGeneration } = rt.session(x.familyId)
        const { copy, tasks, lines: stored } = load(store.data, x.familyId, x.copyId)
        const lines = 'classRef' in x ? stored : localLines(stored, tasks)
        const target =
          'classRef' in x
            ? store.data.cards.find(
                (c) => c.ref === x.classRef && c.sourceId === copy.sourceId && c.state === 'active'
              )
            : undefined
        if (
          'classRef' in x &&
          (!target?.stableKeys || !copy.snapshotId || target.sourceRevision <= copy.sourceRevision)
        )
          throw new CommandError('STALE_VERSION')
        const next =
          'cancel' in x
            ? []
            : 'patches' in x
              ? patchLines(lines, x.patches, newId)
              : linesOf(
                  target!.title,
                  target!.publicItems.map((r, i) => ({ ...r, itemId: target!.stableKeys![i] }))
                )
        const ref = newId()
        const r = plan(
          lines,
          next,
          tasks,
          copy.version,
          copy.sourceRevision,
          ref,
          rt.now().getTime(),
          target?.sourceRevision,
          target?.snapshotId,
          store.data.trips?.[tasks.find((t) => t.sourceFacts?.kind === 'meeting')?.taskId ?? ''] ??
            copy.preparation?.trip,
          copy.preparation?.decisions,
          'cancel' in x
        )
        reviews.set(ref, {
          ...r,
          familyId: x.familyId,
          copyId: x.copyId,
          actorId,
          generation: membershipGeneration
        })
        return r.preview
      }),
    'preparation.confirmChange': (x) =>
      store.write(rt, 'preparation.confirmChange', x, (db) => {
        const { actorId, membershipGeneration } = rt.session(x.familyId)
        const r = reviews.get(x.reviewRef)
        if (
          !r ||
          r.familyId !== x.familyId ||
          r.copyId !== x.copyId ||
          r.actorId !== actorId ||
          r.generation !== membershipGeneration
        )
          throw new CommandError('FORBIDDEN')
        const { copy, tasks, lines } = load(db, x.familyId, x.copyId)
        const now = rt.now().getTime()
        const result = (changed: number) => ({
          changed,
          viewRevision: (db.revisions[x.familyId] ?? 5) + 1,
          copyId: copy.copyId,
          appliedRevision: copy.sourceRevision
        })
        if (r.targetSnapshotId && copy.sourceRevision === r.preview.targetRevision) return result(0)
        if (now >= r.preview.due) throw new CommandError('STALE_VERSION')
        requireVersion(copy.version, x.expectedVersion)
        requireVersion(copy.version, r.preview.copyVersion)
        const { next, modified } = applyPlan(r, lines, tasks, x.decisions, now, (l) => {
          const localItemId = newId()
          const t: Task = {
            taskId: newId(),
            localItemId,
            sourceItemId: localItemId,
            familyId: x.familyId,
            copyId: copy.copyId,
            title: l.publicFact.title,
            version: 0,
            done: false,
            doneVersion: 0,
            order: db.tasks.length,
            updatedAt: new Date(now).toISOString()
          }
          db.tasks.push(t)
          return t
        })
        if (r.preview.cancel) copy.cancelled = true
        const records = (db.confirmedChanges ??= {})
        for (const [k, v] of Object.entries(records)) if (v.due <= now) delete records[k]
        records[digest([actorId, x.familyId, membershipGeneration, x.operationId])] = {
          copyId: x.copyId,
          due: now + 86400000
        }
        copy.lines = copy.snapshotId && !r.targetSnapshotId && !r.preview.cancel ? lines : next
        copy.version++
        copy.sourceRevision = r.preview.targetRevision
        for (const r of db.reminders ?? [])
          if (modified.has(r.taskId) && ['scheduled', 'sending'].includes(r.state)) r.state = 'cancelled'
        reconcile(db, now)
        return result(modified.size)
      })
  }
}
