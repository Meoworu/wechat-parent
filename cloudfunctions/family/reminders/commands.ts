import {
  taskInstant,
  requireVersion,
  type Handlers,
  type Input,
  type ReminderOptions,
  type ReminderRecord,
  type TaskRef
} from '@orange/contracts'
import { ensure, key, member, type Tx, type Context, type Home } from '../core/cloudbase'
import { activityEnv } from '../activity/read'
import { personal } from '../activity/personal'
import { inspect } from '../activity/gate'
import { find } from '../tasks/commands'

export type Job = ReminderRecord & { kind: 'reminder'; due: number; template: string }
export const reminderId = (task: string) => key('reminder', task)
export async function invalidate(tx: Tx, task: string, now: number) {
  const id = reminderId(task),
    r = await tx.get<Job>(id)
  if (r && (r.state === 'scheduled' || r.state === 'sending')) {
    await tx.put(id, {
      ...r,
      state: 'cancelled',
      updatedAt: new Date(now).toISOString(),
      version: r.version + 1
    })
  }
}
export function reminders(ctx: Context, template?: string): Partial<Handlers> {
  const { actorId, now } = ctx
  async function check(tx: Tx, h: Home, x: TaskRef) {
    const { task: t, activityId } = await find(tx, h, x.taskId)
    const activityToken = activityId
      ? (await inspect({ key }, tx, activityId, t.taskId, actorId, h)).token
      : undefined
    ensure(!activityId || activityToken, 'REMINDER_UNAVAILABLE')
    const m = member(h, actorId)
    ensure(
      t.responsibleCaregiverId &&
        m.caregiverId === t.responsibleCaregiverId &&
        h.roster.caregivers.some((c) => c.caregiverId === m.caregiverId && c.memberRef === actorId)
    )
    const taskAt = taskInstant(t)
    ensure(!t.done && taskAt && taskAt > now(), 'REMINDER_UNAVAILABLE')
    const id = reminderId(t.taskId),
      r = await tx.get<Job>(id)
    const mine =
      r &&
      r.actorId === actorId &&
      r.membershipGeneration === m.membershipGeneration &&
      r.assignmentVersion === (t.assignmentVersion ?? 0) &&
      r.taskAt === taskAt &&
      r.activityToken === activityToken
    const view: ReminderOptions = {
      templateId: template,
      now: now(),
      taskAt,
      version: t.version,
      generation: r?.generation ?? 0,
      state: mine ? r.state : 'off',
      fireAt: mine ? r.fireAt : undefined
    }
    if (!template && ['off', 'cancelled', 'failed'].includes(view.state)) view.state = 'missing'
    return { id, r, m, t, view, activityToken }
  }
  function change(
    action: 'reminder.enable' | 'reminder.disable',
    x: Input<'reminder.enable' | 'reminder.disable'>
  ) {
    if ('personalId' in x) return personal(activityEnv(ctx), x, template)
    return ctx.write(action, x, async (tx, h, prior) => {
      const { id, m, t, view, activityToken } = await check(tx, h, x)
      if (prior) return { id, value: view }
      requireVersion(view.version, x.expectedVersion)
      requireVersion(view.generation, x.generation)
      if ('authorization' in x) {
        if (!template) return { id, value: { ...view, state: 'missing' as const } }
        if (x.authorization !== 'accepted') {
          view.state = x.authorization === 'denied' ? 'denied' : 'unauthorized'
          return { id, value: view }
        }
        ensure(
          x.fireAt > now() && x.fireAt <= view.taskAt && ['off', 'cancelled', 'failed'].includes(view.state),
          'REMINDER_UNAVAILABLE'
        )
        view.generation++
        view.state = 'scheduled'
        view.fireAt = x.fireAt
        await tx.put(id, {
          kind: 'reminder',
          activityToken,
          state: 'scheduled',
          template,
          templateKey: 'once',
          due: x.fireAt,
          fireAt: x.fireAt,
          taskAt: view.taskAt,
          actorId,
          membershipGeneration: m.membershipGeneration,
          assignmentVersion: t.assignmentVersion ?? 0,
          taskId: x.taskId,
          familyId: x.familyId,
          reminderId: id,
          version: 1,
          updatedAt: new Date(now()).toISOString(),
          generation: view.generation
        } satisfies Job)
      } else if (view.state === 'scheduled' || view.state === 'sending') {
        await invalidate(tx, x.taskId, now())
        view.state = 'cancelled'
      }
      return { id, value: view }
    })
  }
  return {
    'reminder.options': (x) =>
      'personalId' in x
        ? personal(activityEnv(ctx), x, template)
        : ctx.db.run(async (tx) => (await check(tx, await ctx.access(tx, x.familyId), x)).view),
    'reminder.enable': (x) => change('reminder.enable', x),
    'reminder.disable': (x) => change('reminder.disable', x)
  }
}
