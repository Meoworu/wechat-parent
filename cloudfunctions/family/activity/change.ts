import type { Input, PublicFields } from '@orange/contracts'
import type { Tx } from '../core/cloudbase'
import {
  changeKey,
  check,
  lock,
  receipt,
  safe,
  targetKey,
  version,
  transact,
  getActivity,
  type Target,
  type Env
} from './model'
import { meeting, type Activity } from './state'
import { digest } from '../handoff/links'
import type { Home } from '../core/cloudbase'
import type { Row } from '../tasks/commands'

export async function organizer(e: Env, tx: Tx, a: Activity) {
  const h = await tx.get<Home>(e.homeKey(a.organizerTarget))
  return h?.members.some(
    (m) => m.actorId === a.ownerId && m.state === 'active' && m.membershipGeneration === a.generation
  )
    ? a.organizerTarget
    : undefined
}
type Review = { signature: string; after?: PublicFields; due: number }
export function adjust(row: Row, t: Target, d: PublicFields, revision: number, now: number, keep = false) {
  const task = row.task
  if (!keep) task.title = d.title
  if (task.sourceFacts) Object.assign(task.sourceFacts, { date: d.date, time: d.time, place: d.place })
  else if (!keep) task.homeSchedule = { precision: 'minute', date: d.date, time: d.time }
  task.version++
  task.updatedAt = new Date(now).toISOString()
  t.adopted = d
  t.revision = revision
  t.version++
}
async function current(
  e: Env,
  tx: Tx,
  a: Activity,
  x: { familyId?: string; expectedVersion: number },
  after?: PublicFields
) {
  check(a.ownerId === e.actorId)
  check(!a.cancelledAt && meeting(a.detail) > e.now() && a.version === x.expectedVersion, 'REQUEST_CHANGED')
  check((await organizer(e, tx, a)) === x.familyId)
  const h = x.familyId ? await lock(e, tx, x.familyId) : undefined
  const row = h ? await e.find(tx, h, a.organizerTaskId) : undefined
  if (h)
    check(
      h.members.some(
        (m) => m.state === 'active' && m.actorId === e.actorId && m.membershipGeneration === a.generation
      ) && row?.activityId === a.activityId
    )
  if (after) safe(after, e.now(), h)
  const d = a.detail
  const important = !after || d.time !== after.time || d.date !== after.date || d.place !== after.place
  const conflict = !!row && row.task.title !== d.title
  const signature = digest([
    a.activityId,
    e.actorId,
    x.familyId,
    a.version,
    a.revision,
    row && changeKey(row.task),
    after
  ])
  return { signature, h, row, conflict, important }
}
export function changePreview(e: Env, x: Input<'activity.changePreview'>) {
  return transact(e, async (tx) => {
    const a = await getActivity(e, tx, x, true)
    const after = x.intent === 'change' ? x.publicFields : undefined
    check(e.enabled || !after, 'UNAVAILABLE')
    const { h, signature, conflict, important } = await current(e, tx, a, x, after)
    const reviewRef = e.random(),
      id = e.key('actReview', digest(reviewRef)),
      due = e.now() + 600000
    await tx.insert(id, { id, kind: 'actReview', state: 'pending', due, signature, after })
    return {
      reviewRef,
      due,
      before: a.detail,
      after,
      sync: !!h,
      important,
      conflict,
      pending: important ? a.counts.confirmed + a.counts.pending : 0
    }
  })
}
export function confirm(
  e: Env,
  x: Input<'activity.confirmChange'> | Input<'activity.cancel'>,
  cancel: boolean
) {
  return transact(e, async (tx) => {
    const a = await getActivity(e, tx, x, true)
    check(a.ownerId === e.actorId)
    if (x.familyId) check((await organizer(e, tx, a)) === x.familyId && !!(await e.access(tx, x.familyId)))
    if (
      await receipt(
        e,
        tx,
        cancel ? 'activity.cancel' : 'activity.confirmChange',
        x,
        x.familyId ? a.generation : undefined,
        { activityId: a.activityId, committedVersion: x.expectedVersion + 1 }
      )
    )
      return version(e, tx, a)
    const review = await tx.get<Review>(e.key('actReview', digest(x.reviewRef)))
    check(review && review.due > e.now() && !!review.after !== cancel, 'STALE_VERSION')
    check(e.enabled || cancel, 'UNAVAILABLE')
    const { after } = review
    const { h, signature, row, conflict, important } = await current(e, tx, a, x, after)
    check(review.signature === signature, 'STALE_VERSION')
    check(!conflict || cancel || ('decisions' in x && x.decisions), 'REVIEW_REQUIRED')
    a.version++
    a.revision++
    a.updatedAt = e.now()
    if (!after) a.cancelledAt = e.now()
    else {
      a.detail = after
      if (important) {
        a.arrangementRevision++
        a.counts.pending += a.counts.confirmed
        a.counts.adults = a.counts.children = a.counts.confirmed = 0
      }
    }
    if (h && row) {
      const k = targetKey(e, a.activityId, 'family', h.familyId),
        t = await tx.get<Target>(k)
      check(t?.organizer && t.taskId === row.task.taskId)
      if (after)
        adjust(row, t, after, a.arrangementRevision, e.now(), 'decisions' in x && x.decisions === 'keep')
      await tx.put(k, t)
      await e.save(tx, h, row, e.now(), important)
    }
    await tx.put(e.key('act', a.activityId), a)
    return version(e, tx, a)
  })
}
