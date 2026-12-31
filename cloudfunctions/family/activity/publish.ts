import type { Input, PublicFields } from '@orange/contracts'
import { digest } from '../handoff/links'
import {
  check,
  lock,
  memberGeneration,
  changeKey,
  getActivity,
  safe,
  targetKey,
  transact,
  version,
  receipt,
  type Env,
  type Target
} from './model'
import type { Activity } from './state'
type Preview = {
  actorId: string
  familyId: string
  generation: number
  taskId: string
  taskVersion: string
  detail: PublicFields
  version: number
  due: number
}
export const binding = (e: Env, taskId: string) => e.key('actBinding', e.actorId, taskId)
export function preview(e: Env, x: Input<'activity.preview'>) {
  return transact(e, async (tx) => {
    check(e.enabled, 'UNAVAILABLE')
    const h = await e.access(tx, x.familyId),
      generation = memberGeneration(h, e.actorId)
    const { task: t } = await e.find(tx, h, x.taskId)
    check(t.version === x.taskVersion && !t.done, 'STALE_VERSION')
    const d = x.publicFields
    safe(d, e.now(), h)
    const actual = t.sourceFacts ?? t.homeSchedule
    check(
      actual?.date === d.date &&
        'time' in actual &&
        actual.time === d.time &&
        (!t.sourceFacts || t.sourceFacts.place === d.place) &&
        t.title === d.title,
      'REVIEW_REQUIRED'
    )
    const previewRef = await e.reference(tx, e.actorId, 'activityPreview', x.operationId)
    const id = e.key('actPreview', digest(previewRef))
    const prior = await receipt(e, tx, 'activity.preview', x, generation, {
      taskId: t.taskId,
      committedVersion: t.version
    })
    const old = await tx.get<Preview>(id)
    const due = old?.due ?? e.now() + 86400000
    if (prior) check(old && old.due > e.now(), 'STALE_VERSION')
    else {
      await tx.insert(id, {
        id,
        kind: 'actPreview',
        state: 'pending',
        actorId: e.actorId,
        familyId: x.familyId,
        generation,
        taskId: t.taskId,
        taskVersion: changeKey(t),
        detail: d,
        version: 1,
        due
      })
      const pending = e.key('actPending', e.actorId, t.taskId)
      await tx.put(pending, {
        id: pending,
        kind: 'actPending',
        state: 'pending',
        operationId: x.operationId,
        due,
        generation
      })
    }
    return { previewRef, version: 1, due, detail: d, card: { title: d.title, date: d.date, time: d.time } }
  })
}
export function publish(e: Env, x: Input<'activity.publish'>) {
  return transact(e, async (tx) => {
    check(e.enabled, 'UNAVAILABLE')
    const h = await lock(e, tx, x.familyId)
    const p = await tx.get<Preview>(e.key('actPreview', digest(x.previewRef)))
    check(
      p &&
        p.actorId === e.actorId &&
        p.familyId === x.familyId &&
        p.generation === memberGeneration(h, e.actorId),
      'LINK_UNAVAILABLE'
    )
    check(p.version === x.expectedVersion && p.due > e.now(), 'STALE_VERSION')
    const id = binding(e, p.taskId)
    const existing = await tx.get<{ activityId: string }>(id)
    const activityId = existing?.activityId ?? e.random()
    await receipt(e, tx, 'activity.publish', x, p.generation, {
      taskId: p.taskId,
      activityId,
      committedVersion: 1
    })
    if (existing) {
      const a = await getActivity(e, tx, existing)
      check(digest(a.detail) === digest(p.detail) && !a.cancelledAt, 'REQUEST_CHANGED')
      safe(a.detail, e.now(), h)
      return version(e, tx, a)
    }
    const row = await e.find(tx, h, p.taskId)
    check(!row.task.done && changeKey(row.task) === p.taskVersion && !row.activityId, 'STALE_VERSION')
    safe(p.detail, e.now(), h)
    const a: Activity = {
      kind: 'activity',
      activityId,
      ownerId: e.actorId,
      organizerTarget: h.familyId,
      organizerTaskId: p.taskId,
      generation: p.generation,
      detail: p.detail,
      version: 1,
      revision: 1,
      arrangementRevision: 1,
      counts: { confirmed: 0, adults: 0, children: 0, pending: 0, declined: 0 },
      updatedAt: e.now(),
      nextOrdinal: 1
    }
    const result = await version(e, tx, a)
    const target: Target = {
      kind: 'activityTarget',
      activityId,
      targetKind: 'family',
      targetId: h.familyId,
      taskId: p.taskId,
      organizer: true,
      adopted: p.detail,
      revision: 1,
      version: 1
    }
    await tx.insert(id, { activityId })
    await tx.insert(e.key('act', activityId), a)
    await tx.insert(e.key('actRef', digest(result.ref)), { activityId, purpose: 'activity' })
    await tx.insert(targetKey(e, activityId, 'family', h.familyId), target)
    row.activityId = activityId
    await e.save(tx, h, row, e.now(), true)
    return result
  })
}
