import { CommandError, taskDate, transport, type Kind, type Summary, type Task } from '@orange/contracts'
import type { Pointer } from './task-link'
import { active } from './guards'

export interface Request extends Pointer {
  activityGrants?: string[]
  creatorMemberId: string
  creatorGeneration: number
  priorCaregiverId?: string
  kind: Kind
  taskAt: string
  respondUntil: number
  accessUntil: number
  state: 'open' | 'taken' | 'done' | 'closed'
  winnerResponseId?: string
  closeReason?: 'expired' | 'revoked' | 'quit' | 'changed' | 'completed'
  version: number
}
const zone = '+08:00'
// 模拟家庭统一使用上海日历，不依赖设备所在时区。
export const localTime = (ms: number) => new Date(ms + 28800000).toISOString().slice(0, 19) + zone
export function windowFor(t: Task, kind: Kind, now: number, until?: number) {
  const day = taskDate(t)
  const time =
    t.homeSchedule?.precision === 'minute'
      ? t.homeSchedule.time
      : !t.homeSchedule && !t.sourceFacts?.pending
        ? t.sourceFacts?.time
        : undefined
  if (
    t.done ||
    !day ||
    (transport(kind) && (!time || (!t.homeSchedule && t.sourceFacts?.kind === 'deadline')))
  )
    throw new CommandError('REVIEW_REQUIRED')
  const end = Date.parse(day + 'T00:00:00' + zone) + 86400000
  const taskAt = time ? day + 'T' + time + ':00' + zone : day
  const respondUntil = time ? Date.parse(taskAt) : end
  const accessUntil = until ?? end
  if (!(now < respondUntil && respondUntil <= accessUntil && accessUntil <= end))
    throw new CommandError('REVIEW_REQUIRED')
  return { kind, taskAt, respondUntil, accessUntil }
}
export const summary = (r: ReturnType<typeof windowFor>): Summary => ({
  kind: r.kind,
  taskAt: r.taskAt,
  respondUntil: localTime(r.respondUntil),
  accessUntil: localTime(r.accessUntil)
})
export const live = (r: Request, now: number) =>
  r.state === 'open' ? active(now, r.respondUntil) : r.state === 'taken' && active(now, r.accessUntil)
export const urgent = (r: Request, now: number) =>
  transport(r.kind) &&
  now >= r.respondUntil - 1800000 &&
  (r.state === 'open' || (r.closeReason === 'expired' && !r.winnerResponseId))
export const current = (list: Request[], t: Task) =>
  list.find((r) => r.requestId === t.handoffId && r.familyId === t.familyId && r.taskId === t.taskId)
