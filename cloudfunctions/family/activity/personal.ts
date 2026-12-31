import { type Input, type ReminderOptions, requireVersion } from '@orange/contracts'
import { inspect } from './gate'
import { check, receipt, transact, type Env } from './model'
import type { Job } from '../reminders/commands'
type Personal = Extract<
  Input<'reminder.options' | 'reminder.enable' | 'reminder.disable'>,
  { personalId: string }
>
export function personal(e: Env, x: Personal, template?: string) {
  return transact(e, async (tx) => {
    const { personalId } = x
    const row = await tx.get<{ kind: string; actorId: string; activityId: string; done: boolean }>(personalId)
    check(row?.kind === 'personalEntry' && row.actorId === e.actorId)
    if ('operationId' in x) await tx.lockActivity?.(e.key('act', row.activityId))
    const { token, taskAt, version } = await inspect(e, tx, row.activityId, personalId, e.actorId)
    const now = e.now()
    check(token && !row.done && taskAt > now, 'REMINDER_UNAVAILABLE')
    const id = e.key('personalReminder', personalId),
      job = await tx.get<Job>(id)
    const mine = job?.actorId === e.actorId && job.activityToken === token
    const view: ReminderOptions = {
      now,
      taskAt,
      version,
      generation: job?.generation ?? 0,
      templateId: template,
      state: mine ? job.state : template ? 'off' : 'missing',
      fireAt: mine ? job.fireAt : undefined
    }
    if (!('operationId' in x)) return view
    if (
      await receipt(e, tx, 'authorization' in x ? 'reminder.enable' : 'reminder.disable', x, undefined, {
        targetKey: personalId,
        activityId: row.activityId,
        committedVersion: version
      })
    )
      return view
    requireVersion(view.generation, x.generation)
    requireVersion(version, x.expectedVersion)
    const updatedAt = new Date(now).toISOString()
    if (!('authorization' in x)) {
      if (job && mine && ['scheduled', 'sending'].includes(job.state)) {
        view.state = 'cancelled'
        await tx.put(id, { ...job, updatedAt, state: view.state, version: job.version + 1 })
      }
    } else if (!template) view.state = 'missing'
    else if (x.authorization !== 'accepted')
      view.state = x.authorization === 'denied' ? 'denied' : 'unauthorized'
    else {
      check(
        x.fireAt > now && x.fireAt <= taskAt && ['off', 'cancelled', 'failed'].includes(view.state),
        'REMINDER_UNAVAILABLE'
      )
      view.generation++
      view.fireAt = x.fireAt
      view.state = 'scheduled'
      await tx.put(id, {
        kind: 'reminder',
        templateKey: 'once',
        template,
        actorId: e.actorId,
        personalId,
        taskId: personalId,
        familyId: 'personal',
        taskAt,
        activityToken: token,
        assignmentVersion: 0,
        membershipGeneration: 0,
        reminderId: id,
        version: 1,
        generation: view.generation,
        updatedAt,
        due: x.fireAt,
        fireAt: x.fireAt,
        state: view.state
      } satisfies Job)
    }
    return view
  })
}
