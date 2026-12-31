import type { Membership, Task } from '@orange/contracts'
import { type Request, live } from './request'
import { type Response } from './responses'
import { type Grant, winner } from './grants'
import { linked } from './task-link'
import type { Instruction } from './instructions'
import type { Link } from './links'

type Records = { instructions: Instruction[]; links: Link[]; responses: Response[]; grants: Grant[] }
export function reason(
  t: Task,
  r: Request,
  h: Records,
  members: Membership[],
  now: number
): Request['closeReason'] {
  if (t.handoffId !== r.requestId) return 'changed'
  if (t.done) return 'completed'
  if (!live(r, now)) return 'expired'
  if (!linked(t, r)) return 'changed'
  if (r.state === 'taken') {
    const p = h.responses.find((p) => p.responseId === r.winnerResponseId)
    const person = winner(members, r, t, p, h.grants, now)
    if (!person) return 'changed'
    // 本家接手人仍有效时，发起人退出不改变已确定的家内分工。
    if (person.respondentRole === 'member') return
  }
  if (
    !members.some(
      (m) =>
        m.familyId === r.familyId &&
        m.actorId === r.creatorMemberId &&
        m.state === 'active' &&
        m.membershipGeneration === r.creatorGeneration
    )
  )
    return 'changed'
}
export function replan(t: Task) {
  delete t.plannedCaregiverId
  delete t.responsibleCaregiverId
  t.assignmentState = 'replan'
  t.assignmentVersion = (t.assignmentVersion ?? 0) + 1
  t.manualLock = true
  t.temporary = true
}
export function finish(
  h: Records,
  t: Task,
  r: Request,
  why: NonNullable<Request['closeReason']>,
  now: number
) {
  if (r.state !== 'open' && r.state !== 'taken') return
  const taken = r.state === 'taken'
  r.closeReason = why
  r.state = why === 'completed' ? 'done' : 'closed'
  r.version++
  for (const g of h.grants)
    if (g.requestId === r.requestId && g.state === 'active') {
      g.state = 'ended'
      g.version++
    }
  for (const l of h.links)
    if (l.requestId === r.requestId) {
      l.expiresAt = Math.min(l.expiresAt, now)
      l.version++
    }
  h.instructions = h.instructions.filter((i) => i.requestId !== r.requestId)
  for (const p of h.responses)
    if (p.requestId === r.requestId) {
      p.displayAlias = ''
      p.matchCode = ''
      p.version++
    }
  if (t.handoffId !== r.requestId || t.familyId !== r.familyId || t.taskId !== r.taskId) return
  delete t.handoffId
  t.handoffVersion = (t.handoffVersion ?? 0) + 1
  if (taken && !t.done && t.assignmentVersion === r.assignmentVersion) replan(t)
  if (!t.done) t.version++
  t.updatedAt = new Date(now).toISOString()
}
