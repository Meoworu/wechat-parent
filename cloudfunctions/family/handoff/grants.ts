import type { Task, Membership } from '@orange/contracts'
import type { Request } from './request'
import { linked } from './task-link'
import { matches, type Response } from './responses'

export type Grant = {
  requestId: string
  responseId: string
  actorId: string
  taskId: string
  detailsVersion: number
  expiresAt: number
  state: 'active' | 'ended'
  version: number
}
export function grant(r: Request, p: Response): Grant {
  return {
    requestId: r.requestId,
    taskId: r.taskId,
    responseId: p.responseId,
    actorId: p.actorId,
    detailsVersion: r.detailsVersion,
    expiresAt: r.accessUntil,
    state: 'active',
    version: 1
  }
}
export function winner(
  list: Membership[],
  r: Request,
  t: Task,
  p: Response | undefined,
  grants: Grant[],
  now: number
) {
  if (
    !p ||
    p.state !== 'accepted' ||
    p.responseId !== r.winnerResponseId ||
    !matches(list, r, p) ||
    r.state !== 'taken' ||
    !linked(t, r) ||
    t.done ||
    now >= r.accessUntil
  )
    return
  if (p.respondentRole === 'member') return p
  const access = grants.find(
    (g) =>
      g.requestId === r.requestId &&
      g.actorId === p.actorId &&
      g.responseId === p.responseId &&
      g.taskId === t.taskId &&
      g.detailsVersion === r.detailsVersion &&
      g.state === 'active' &&
      now < g.expiresAt
  )
  if (access) return p
}
