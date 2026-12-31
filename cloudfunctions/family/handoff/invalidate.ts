import { inspect } from '../activity/gate'
import type { HelpProgress, Task, Membership } from '@orange/contracts'
import { key, ensure, member, bump, homeKey, type Home, type Tx, type Database } from '../core/cloudbase'
import { finish, reason } from './transitions'
import type { Grant } from './grants'
import type { Link } from './links'
import type { Instruction } from './instructions'
import { urgent, type Request } from './request'
import { mine, validOffers, type Response } from './responses'
import { allowed, manages } from './guards'
import { invalidate } from '../reminders/commands'
import type { Row } from '../tasks/commands'

export type Bundle = {
  kind: 'handoff'
  id: string
  state: 'pending' | 'ended'
  due: number
  request: Request
  responses: Response[]
  grants: Grant[]
  links: Link[]
  instructions: Instruction[]
}
export const bundleKey = (id: string) => key('handoff', id)
export function person(h: Home, actor: string): Membership {
  const m = member(h, actor)
  return { ...m, caregiverId: h.roster.caregivers.find((c) => c.memberRef === actor)?.caregiverId }
}
export function invalid(b: Bundle, h: Home, t: Task, now: number) {
  const r = b.request,
    p = b.responses.find((x) => x.responseId === r.winnerResponseId)
  if (
    t.stopped ||
    (p?.respondentRole === 'member' &&
      !h.roster.caregivers.some(
        (c) => c.memberRef === p.actorId && c.caregiverId === t.responsibleCaregiverId
      ))
  )
    return 'changed'
  return reason(t, r, b, h.members, now)
}
export async function end(
  tx: Tx,
  h: Home,
  t: Task,
  b: Bundle,
  why: NonNullable<Request['closeReason']>,
  now: number
) {
  const r = b.request
  finish(b, t, r, why, now)
  b.state = 'ended'
  b.due = now
  h.handoffs = h.handoffs?.filter((i) => i !== r.requestId)
  await tx.put(b.id, b)
  await invalidate(tx, t.taskId, now)
}
export async function stopHelp(tx: Tx, h: Home, t: Task, now: number, force = false) {
  if (!t.handoffId) return
  const b = await tx.get<Bundle>(bundleKey(t.handoffId))
  ensure(b?.request.familyId === h.familyId && b.request.taskId === t.taskId, 'REVIEW_REQUIRED')
  const why = invalid(b, h, t, now) ?? (force ? 'changed' : undefined)
  if (why) await end(tx, h, t, b, why, now)
}
export function progress(h: Home, t: Task, b: Bundle, actor: string, now: number): HelpProgress {
  const m = person(h, actor),
    r = b.request
  const offers = validOffers(h.members, b.responses, r)
  const p = b.responses.find((x) => x.responseId === r.winnerResponseId)
  return {
    state: r.state === 'open' && offers.valid.length ? 'waiting' : r.state,
    version: r.version,
    urgent: urgent(r, now),
    changed: offers.changed,
    alias: r.state === 'taken' && p?.respondentRole === 'external' ? p.displayAlias : undefined,
    canQuit: r.state === 'taken' && p?.actorId === actor,
    canRevoke: manages(m, r),
    canReview: r.state === 'open' && allowed(m, r, !!mine(b.responses, r, actor)),
    canResend: r.state === 'open' && r.creatorMemberId === actor
  }
}
export async function reconcileHelp(db: Database, id: string, now: number) {
  return db.run(async (tx) => {
    const peek = await tx.get<Bundle>(id)
    if (peek?.state !== 'pending') return
    const fid = homeKey(peek.request.familyId)
    await tx.lockHome?.(fid)
    const b = await tx.get<Bundle>(id),
      h = await tx.get<Home>(fid)
    if (!h || b?.state !== 'pending') return
    const row = await tx.get<Row>(b.request.taskId)
    if (!row || row.familyId !== h.familyId) return
    const grants = row.activityId
      ? (await inspect({ key }, tx, row.activityId, row.task.taskId, b.request.creatorMemberId, h)).grants
      : undefined
    const why =
      grants && !b.request.activityGrants?.some((g) => grants.includes(g))
        ? 'changed'
        : invalid(b, h, row.task, now)
    if (why) {
      await end(tx, h, row.task, b, why, now)
      await tx.put(row.task.taskId, row)
      await bump(tx, h)
      return
    }
    return b
  })
}
