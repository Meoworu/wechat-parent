import type { Input } from '@orange/contracts'
import { check, getActivity, groupOf, receipt, response, transact, type Env } from './model'
import { meeting, projectActivity, type Response, type Activity } from './state'

function count(a: Activity, r: Response, delta: number) {
  const group = groupOf(a, r)
  a.counts[group] += delta
  if (group === 'confirmed') {
    a.counts.adults += delta * r.adults
    a.counts.children += delta * r.children
    check(Number.isSafeInteger(a.counts.adults + a.counts.children), 'INVALID_INPUT')
  }
}
export function reply(e: Env, x: Input<'activity.reply'>) {
  return transact(e, async (tx) => {
    const a = await getActivity(e, tx, x, true),
      actorId = e.actorId
    const old = await response(e, tx, a.activityId)
    if (
      await receipt(e, tx, 'activity.reply', x, undefined, {
        activityId: a.activityId,
        committedVersion: x.expectedResponseVersion + 1
      })
    )
      return projectActivity(a, old, actorId, e.now())
    check(
      e.enabled &&
        meeting(a.detail) > e.now() &&
        !a.cancelledAt &&
        x.arrangementRevision === a.arrangementRevision,
      'REQUEST_CHANGED'
    )
    check((old?.responseVersion ?? 0) === x.expectedResponseVersion, 'STALE_VERSION')
    if (old) count(a, old, -1)
    const r: Response = {
      kind: 'response',
      activityId: a.activityId,
      actorId,
      alias: x.alias,
      choice: x.choice,
      adults: x.adults ?? 0,
      children: x.children ?? 0,
      ordinal: old?.ordinal ?? a.nextOrdinal++,
      updatedAt: e.now(),
      arrangementRevision: a.arrangementRevision,
      confirmed:
        x.choice === 'yes' ? { date: a.detail.date, time: a.detail.time, place: a.detail.place } : undefined,
      responseVersion: x.expectedResponseVersion + 1,
      generation: (old?.generation ?? 1) + Number(x.choice === 'no')
    }
    count(a, r, 1)
    a.revision++
    const id = e.key('response', a.activityId, actorId)
    if (old) await tx.put(id, r)
    else await tx.insert(id, r)
    await tx.put(e.key('act', a.activityId), a)
    return projectActivity(a, r, actorId, e.now())
  })
}
