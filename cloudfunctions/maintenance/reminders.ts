import { inspect } from '../family/activity/gate'
import { key } from '../family/core/cloudbase'
import { taskInstant } from '@orange/contracts'
import { type Database, type Account, type Home, homeKey, randomId } from '../family/core/cloudbase'
import type { Job } from '../family/reminders/commands'
import type { Row } from '../family/tasks/commands'
type Result = 'accepted' | 'failed' | 'unknown'
type Send = (recipient: string, template: string) => Promise<Result>
export async function scan(db: Database, send: Send, now = Date.now) {
  for (const candidate of await db.query<Job>({ kind: 'reminder', state: 'scheduled' }, now())) {
    const id = candidate.reminderId,
      attemptId = randomId()
    const verify = (claim: boolean) =>
      db.run(async (tx) => {
        // 首次读取只用于锁顺序。等待期间可能已更换授权、取消或改期。
        const prior = await tx.get<Row>(candidate.taskId)
        if (prior?.activityId) await tx.lockActivity?.(key('act', prior.activityId))
        if (!candidate.personalId) await tx.lockHome?.(homeKey(candidate.familyId))
        const job = await tx.get<Job>(id)
        if (
          !job ||
          job.generation !== candidate.generation ||
          job.taskId !== candidate.taskId ||
          job.familyId !== candidate.familyId ||
          job.personalId !== candidate.personalId ||
          job.template !== candidate.template ||
          job.actorId !== candidate.actorId ||
          job.due > now() ||
          (claim ? job.state !== 'scheduled' : job.state !== 'sending' || job.attemptId !== attemptId)
        )
          return
        const row = await tx.get<Row & { actorId?: string; done?: boolean }>(job.taskId)
        if (row?.activityId !== prior?.activityId) return
        const h = job.personalId ? undefined : await tx.get<Home>(homeKey(job.familyId))
        const m = h?.members.find((m) => m.actorId === job.actorId && m.state === 'active')
        const t = job.personalId ? undefined : row?.task
        const activity =
          row?.activityId && (h || job.personalId)
            ? await inspect({ key }, tx, row.activityId, job.taskId, job.actorId, h)
            : undefined
        const a = await tx.get<Account>(job.actorId)
        const ok =
          a &&
          (row?.activityId
            ? !!job.activityToken && activity?.token === job.activityToken
            : !job.activityToken) &&
          (job.personalId
            ? row?.actorId === job.actorId && !row.done && activity?.taskAt === job.taskAt
            : m?.caregiverId &&
              m.membershipGeneration === job.membershipGeneration &&
              t &&
              !t.done &&
              !t.stopped &&
              t.familyId === job.familyId &&
              t.responsibleCaregiverId === m.caregiverId &&
              (t.assignmentVersion ?? 0) === job.assignmentVersion &&
              taskInstant(t) === job.taskAt) &&
          now() < job.fireAt + 60000
        job.version++
        job.updatedAt = new Date(now()).toISOString()
        job.state = ok ? 'sending' : 'cancelled'
        job.attemptId = attemptId
        await tx.put(id, job)
        return ok ? a.openId : undefined
      })
    if (!(await verify(true))) continue
    const recipient = await verify(false)
    if (!recipient) continue
    let state: Result
    try {
      state = await send(recipient, candidate.template)
    } catch {
      state = 'unknown'
    }
    await db.run(async (tx) => {
      const r = await tx.get<Job>(id)
      if (r?.state === 'sending' && r.attemptId === attemptId)
        await tx.put(id, { ...r, state, version: r.version + 1, updatedAt: new Date(now()).toISOString() })
    })
  }
  for (const stale of await db.query<Job>({ kind: 'reminder', state: 'sending' }, now() - 120000)) {
    await db.run(async (tx) => {
      const r = await tx.get<Job>(stale.reminderId)
      if (r?.state === 'sending' && r.attemptId === stale.attemptId)
        await tx.put(r.reminderId, {
          ...r,
          state: 'unknown',
          version: r.version + 1,
          updatedAt: new Date(now()).toISOString()
        })
    })
  }
}
export function sender(sdk: ReturnType<typeof import('../family/core/sdk').platform>): Send {
  return async (touser, templateId) => {
    const field = process.env.ORANGE_THING_FIELD
    if (!field || !/^thing\d+$/.test(field) || templateId !== process.env.ORANGE_ONCE_TEMPLATE)
      return 'failed'
    const result = await sdk.openapi.subscribeMessage.send({
      touser,
      templateId,
      page: 'pages/home/index',
      miniprogramState: 'developer',
      data: { [field]: { value: '有一件家庭待办，请打开查看' } }
    })
    return result?.errCode === 0 ? 'accepted' : typeof result?.errCode === 'number' ? 'failed' : 'unknown'
  }
}
