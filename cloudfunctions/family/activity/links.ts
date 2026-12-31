import { parse, taskSchema, type Input, type ActivityState } from '@orange/contracts'
import type { Home, Tx } from '../core/cloudbase'
import { digest } from '../handoff/links'
import { adjust, organizer } from './change'
import { binding } from './publish'
import { describe } from './summary'
import { meeting, type Activity } from './state'
import {
  activeLink,
  check,
  changeKey,
  getActivity,
  groupOf,
  linkKey,
  lock,
  memberGeneration,
  receipt,
  response,
  targetKey,
  transact,
  type Env,
  type Link,
  type Target
} from './model'
type Choice = { targetKind: 'personal' } | { targetKind: 'family'; familyId: string }
async function context(e: Env, tx: Tx, a: Activity, x: Choice, write = false) {
  const { activityId } = a
  const h =
    x.targetKind === 'family' ? await (write ? lock(e, tx, x.familyId) : e.access(tx, x.familyId)) : undefined
  const generation = h && memberGeneration(h, e.actorId)
  const targetId = h?.familyId ?? e.actorId
  const key = targetKey(e, activityId, x.targetKind, targetId),
    lk = linkKey(e, key, e.actorId)
  const t = await tx.get<Target>(key),
    l = await tx.get<Link>(lk),
    r = await response(e, tx, activityId)
  const row = h && t ? await e.find(tx, h, t.taskId) : undefined
  if (h && t) check(row?.activityId === activityId)
  const signature = digest([
    a.version,
    e.actorId,
    key,
    generation,
    t?.version,
    row && changeKey(row.task),
    r?.responseVersion,
    l?.version
  ])
  const view: ActivityState = {
    joined: activeLink(l, r, h),
    adopted: t?.adopted,
    targetVersion: t?.version ?? 0,
    linkVersion: l?.version ?? 0,
    taskId: h ? t?.taskId : undefined,
    personalId: h ? undefined : t?.taskId,
    outdated:
      !a.cancelledAt &&
      !!t &&
      (t.revision !== a.arrangementRevision || digest(t.adopted) !== digest(a.detail)),
    conflict: !!row && t?.adopted.title !== row.task.title
  }
  return { view, h, row, t, l, key, lk, r, signature, generation, targetId }
}
export function status(e: Env, x: Input<'activity.status'>): Promise<ActivityState> {
  return transact(e, async (tx) => {
    const rec = x.originalOperationId
      ? await tx.get<{
          due: number
          activityId?: string
          taskId?: string
          generation?: number
          targetKey?: string
          action: string
        }>(e.key('actReceipt', e.actorId, x.originalOperationId))
      : undefined
    const fresh = rec && rec.due > e.now()
    let recorded: true | undefined
    let a: Activity
    if ('taskId' in x) {
      const h = await e.access(tx, x.familyId)
      const row = await e.find(tx, h, x.taskId)
      if (fresh && rec.taskId === x.taskId && rec.generation === memberGeneration(h, e.actorId))
        recorded = true
      const b = await tx.get<{ activityId: string }>(binding(e, x.taskId))
      if (!b) {
        const p = await tx.get<{ operationId: string; due: number; generation: number }>(
          e.key('actPending', e.actorId, x.taskId)
        )
        const previewRef =
          p && p.due > e.now() && p.generation === memberGeneration(h, e.actorId)
            ? await e.reference(tx, e.actorId, 'activityPreview', p.operationId)
            : undefined
        return { recorded, previewRef, taskId: x.taskId }
      }
      a = await getActivity(e, tx, b)
      check(
        row.activityId === a.activityId &&
          a.generation === memberGeneration(h, e.actorId) &&
          a.ownerId === e.actorId
      )
    } else a = await getActivity(e, tx, x)
    if (fresh && rec.activityId === a.activityId && !rec.targetKey && !('targetKind' in x)) {
      if (rec.generation === undefined || ((await organizer(e, tx, a)) && rec.generation === a.generation))
        recorded = true
    }
    const result: ActivityState = { ...(await describe(e, tx, a)), recorded }
    if ('activityId' in x) check(result.host || result.myResponse)
    if (result.host) result.organizerFamilyId = await organizer(e, tx, a)
    if ('targetKind' in x) {
      const { view, signature, key, generation } = await context(e, tx, a, x)
      result.recorded =
        fresh && rec.activityId === a.activityId && rec.targetKey === key && rec.generation === generation
          ? true
          : undefined
      if (x.review && view.outdated) {
        const reviewRef = e.random(),
          id = e.key('actTargetReview', digest(reviewRef))
        await tx.insert(id, {
          id,
          kind: 'actTargetReview',
          state: 'pending',
          signature,
          due: e.now() + 600000
        })
        view.reviewRef = reviewRef
      }
      Object.assign(result, view)
    }
    return result
  })
}
export function join(e: Env, x: Input<'activity.join'> | Input<'activity.unlink'>) {
  return transact(e, async (tx) => {
    const a = await getActivity(e, tx, x, true),
      { activityId } = a
    const { view, h, row, t, l, key, lk, r, signature, generation, targetId } = await context(
      e,
      tx,
      a,
      x,
      true
    )
    const adding = 'intent' in x
    if (
      await receipt(e, tx, adding ? 'activity.join' : 'activity.unlink', x, generation, {
        activityId,
        targetKey: key,
        committedVersion: (l?.version ?? 0) + Number(!view.joined || !adding)
      })
    )
      return view
    check(
      r && r.responseVersion === x.expectedResponseVersion && view.linkVersion === x.expectedLinkVersion,
      'STALE_VERSION'
    )
    if (adding) {
      check(
        e.enabled &&
          !a.cancelledAt &&
          meeting(a.detail) > e.now() &&
          groupOf(a, r) === 'confirmed' &&
          x.version === a.version &&
          x.arrangementRevision === a.arrangementRevision,
        'REQUEST_CHANGED'
      )
      check(
        view.targetVersion === x.expectedTargetVersion ||
          (!x.expectedTargetVersion && t?.version === 1 && !view.outdated && x.intent === 'join'),
        'STALE_VERSION'
      )
      if (t && view.outdated) {
        check(x.intent === 'update' && x.reviewRef && x.decisions, 'REVIEW_REQUIRED')
        const review = await tx.get<{ due: number; signature: string }>(
          e.key('actTargetReview', digest(x.reviewRef))
        )
        check(review && review.due > e.now() && review.signature === signature, 'STALE_VERSION')
        const important = t.revision !== a.arrangementRevision
        if (h && row) {
          adjust(row, t, a.detail, a.arrangementRevision, e.now(), x.decisions === 'keep')
          await e.save(tx, h, row, e.now(), important)
        } else {
          t.adopted = a.detail
          t.revision = a.arrangementRevision
          t.version++
        }
        await tx.put(key, t)
      } else if (!t) {
        check(x.intent === 'join', 'STALE_VERSION')
        const taskId = e.random(),
          d = a.detail
        const target: Target = {
          kind: 'activityTarget',
          activityId,
          targetId,
          targetKind: x.targetKind,
          taskId,
          adopted: d,
          revision: a.arrangementRevision,
          version: 1
        }
        await tx.insert(key, target)
        if (h) {
          const familyId = h.familyId,
            copyId = e.random()
          const task = parse(taskSchema, {
            taskId,
            familyId,
            title: d.title,
            sourceFacts: { date: d.date, time: d.time, place: d.place, kind: 'meeting' },
            sourceItemId: taskId,
            copyId,
            version: 1,
            order: h.order++,
            updatedAt: new Date(e.now()).toISOString(),
            localItemId: taskId,
            done: false,
            doneVersion: 0
          })
          await tx.insert(copyId, { kind: 'activityCopy', copyId, familyId, state: 'ready', activityId })
          await e.save(tx, h, { kind: 'task', familyId, task, activityId }, e.now(), false, true)
        } else
          await tx.insert(taskId, {
            kind: 'personalEntry',
            actorId: e.actorId,
            targetKey: key,
            activityId,
            personalId: taskId,
            done: false,
            doneVersion: 0,
            version: 1
          })
      }
    } else check(view.joined, 'STALE_VERSION')
    if (!view.joined || !adding) {
      const link: Link = {
        id: lk,
        state: adding ? 'pending' : 'inactive',
        due: e.now() + 86400000,
        kind: 'activityLink',
        activityId,
        targetKey: key,
        targetId,
        targetKind: x.targetKind,
        actorId: e.actorId,
        generation,
        epoch: r.generation,
        version: (l?.version ?? 0) + 1,
        active: adding
      }
      if (l) await tx.put(lk, link)
      else await tx.insert(lk, link)
    }
    a.revision++
    await tx.put(e.key('act', activityId), a)
    return (await context(e, tx, a, x)).view
  })
}
