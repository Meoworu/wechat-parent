import { introFor } from '../../../../../cloudfunctions/family/roster/profile'
import { applications, cancelGeneral, home } from './applications'
import {
  CommandError,
  inviteDigest,
  parse,
  invitationSchema,
  reminderSchema,
  taskInstant,
  requireVersion,
  type Handlers,
  type Input,
  type TaskExtensions,
  type ReminderOptions,
  type TaskRef,
  type Invitation
} from '@orange/contracts'
import { digest, hex } from '../../../../../cloudfunctions/family/handoff/links'
import { newId } from '../write'
import { reconcile } from './handoff'
import { rosterView, removePerson } from './roster'
import { clone, currentReminder, type Store, type Database } from './store'
import type { Runtime } from './runtime'

function deny(): never {
  throw new CommandError('FORBIDDEN')
}
function gone(): never {
  throw new CommandError('LINK_UNAVAILABLE')
}
const pending = (i: Invitation, now: number) => i.state === 'pending' && i.expiresAt > now

import { gate } from './gate'
import { mockEnv } from './activity'
import { personal } from '../../../../../cloudfunctions/family/activity/personal'
function options(db: Database, rt: Runtime, { familyId, taskId }: TaskRef): ReminderOptions {
  const { actorId, membershipGeneration } = rt.session(familyId)
  const t = db.tasks.find((t) => t.taskId === taskId && t.familyId === familyId) ?? deny()
  if (
    !t.responsibleCaregiverId ||
    !db.rosters[familyId].caregivers.some(
      (c) => c.caregiverId === t.responsibleCaregiverId && c.memberRef === actorId
    )
  )
    deny()
  const now = rt.now().getTime(),
    taskAt = taskInstant(t)
  if (t.done || !taskAt || taskAt <= now) throw new CommandError('REMINDER_UNAVAILABLE')
  const g = gate(db, t, actorId)
  if (g && !g.token) throw new CommandError('REMINDER_UNAVAILABLE')
  const rows = db.reminders?.filter((r) => r.familyId === familyId && r.taskId === taskId) ?? []
  const last = rows.at(-1)
  const mine =
    last?.actorId === actorId &&
    last.activityToken === g?.token &&
    last.membershipGeneration === membershipGeneration &&
    last.assignmentVersion === (t.assignmentVersion ?? 0)
  const state = mine ? last.state : 'off'
  const canEnable = state === 'off' || state === 'cancelled' || state === 'failed'
  return {
    now,
    version: t.version,
    generation: last?.generation ?? 0,
    taskAt,
    state: canEnable && !rt.templateAvailable ? 'missing' : state,
    fireAt: mine ? last.fireAt : undefined
  }
}

export function collaboration(store: Store, rt: Runtime, extensions: TaskExtensions): Partial<Handlers> {
  const now = () => rt.now().getTime()
  const owner = (id: string) => {
    if (rt.session(id).role !== 'owner') deny()
  }
  async function change(
    action: 'reminder.enable' | 'reminder.disable',
    x: Input<'reminder.enable' | 'reminder.disable'>
  ) {
    if ('personalId' in x)
      return rt.run(
        () => personal(mockEnv(store, rt), x, rt.templateAvailable ? 'mock' : undefined),
        true,
        'card'
      )
    const state = await store.write(rt, action, x, (db) => {
      const view = options(db, rt, x)
      requireVersion(view.version, x.expectedVersion)
      requireVersion(view.generation, x.generation)
      const { familyId, taskId } = x
      const updatedAt = rt.now().toISOString()
      const rows = (db.reminders ??= [])
      if ('authorization' in x) {
        if (!rt.templateAvailable) return 'missing' as const
        if (x.authorization !== 'accepted')
          return x.authorization === 'denied' ? ('denied' as const) : ('unauthorized' as const)
        if (
          x.fireAt <= view.now ||
          x.fireAt > view.taskAt ||
          ['scheduled', 'sending', 'unknown', 'accepted'].includes(view.state)
        )
          throw new CommandError('REMINDER_UNAVAILABLE')
        const task = db.tasks.find((t) => t.familyId === familyId && t.taskId === taskId)!
        rows.push(
          parse(reminderSchema, {
            familyId,
            taskId,
            updatedAt,
            version: 1,
            reminderId: newId(),
            activityToken: gate(db, task, rt.actor)?.token,
            state: 'scheduled',
            actorId: rt.actor,
            membershipGeneration: rt.session().membershipGeneration,
            assignmentVersion: task.assignmentVersion ?? 0,
            generation: view.generation + 1,
            fireAt: x.fireAt,
            templateKey: x.templateKey,
            taskAt: view.taskAt
          })
        )
      } else {
        const row = rows.find(
          (r) => r.familyId === familyId && r.taskId === taskId && r.generation === x.generation
        )
        if (row && (row.state === 'scheduled' || (row.state === 'sending' && !row.attemptId))) {
          row.state = 'cancelled'
          row.updatedAt = updatedAt
          row.version++
        }
      }
    })
    const latest = options(store.data, rt, x)
    return state && latest.generation === x.generation ? { ...latest, state } : latest
  }
  return {
    'invite.create': async (x) => {
      owner(x.familyId)
      const actor = rt.actor
      const ref = await rt.randomBytes()
      if (actor !== rt.actor || ref.length !== 24) deny()
      const inviteRef = hex(ref)
      const card = await store.write(rt, 'invite.create', x, (db) => {
        const { familyId, caregiverId } = x
        owner(familyId)
        const c = db.rosters[familyId].caregivers.find((c) => c.caregiverId === caregiverId) ?? deny()
        if (c.memberRef) deny()
        requireVersion(c.version, x.expectedVersion)
        const rows = (db.invitations ??= [])
        const refDigest = inviteDigest(digest, inviteRef)
        for (const i of rows) {
          if (i.refDigest === refDigest) gone()
          if (i.familyId === familyId && i.caregiverId === caregiverId && i.state === 'pending') {
            if (pending(i, now())) throw new CommandError('STALE_VERSION')
            i.state = 'expired'
            i.updatedAt = rt.now().toISOString()
            i.version++
          }
        }
        introFor(home(db, familyId), x.intro, true)
        const inviteId = newId()
        rows.push(
          parse(invitationSchema, {
            intro: x.intro,
            refDigest,
            inviteId,
            familyId,
            caregiverId,
            updatedAt: rt.now().toISOString(),
            version: 1,
            state: 'pending',
            expiresAt: now() + 86400000
          })
        )
        return { inviteId, inviteRef, version: 1 }
      })
      owner(x.familyId)
      if (!store.data.invitations?.some((i) => i.inviteId === card.inviteId && pending(i, now()))) gone()
      return card
    },
    'invite.cancel': async (x) => {
      await store.write(rt, 'invite.cancel', x, (db) => {
        owner(x.familyId)
        if (cancelGeneral(db, x, rt)) return
        const i =
          db.invitations?.find((i) => i.familyId === x.familyId && i.inviteId === x.inviteId) ?? deny()
        if (!pending(i, now())) gone()
        requireVersion(i.version, x.expectedVersion)
        i.state = 'cancelled'
        i.version++
        i.updatedAt = rt.now().toISOString()
      })
      owner(x.familyId)
      return rosterView(store.data, x.familyId, now())
    },
    ...applications(store, rt),
    'member.remove': async (x) => {
      const { familyId, caregiverId } = x
      await store.write(rt, 'member.remove', x, (db) => {
        owner(familyId)
        const c = db.rosters[familyId].caregivers.find((c) => c.caregiverId === caregiverId) ?? deny()
        const m =
          db.memberships?.find(
            (m) =>
              m.familyId === familyId &&
              m.actorId === c.memberRef &&
              m.caregiverId === caregiverId &&
              m.state === 'active' &&
              m.role === 'member'
          ) ?? deny()
        requireVersion(c.version, x.expectedVersion)
        m.state = 'removed'
        m.updatedAt = rt.now().toISOString()
        m.version++
        reconcile(db, now())
        removePerson(db, familyId, c, m.updatedAt, extensions)
        reconcile(db, now())
      })
      owner(familyId)
      return rosterView(store.data, familyId, now())
    },
    'reminder.options': async (x) =>
      'personalId' in x
        ? rt.run(
            () => personal(mockEnv(store, rt), x, rt.templateAvailable ? 'mock' : undefined),
            false,
            'card'
          )
        : rt.run(() => options(store.data, rt, x)),
    'reminder.enable': (x) => change('reminder.enable', x),
    'reminder.disable': (x) => change('reminder.disable', x)
  }
}

// 本地固定时钟驱动。独占后让出一次执行权，发送前重新从共享快照校验。
export function scheduledRows(db: Database) {
  const personal = Object.values(db.activities ?? {}).filter(
    (r): r is import('../../../../../cloudfunctions/family/reminders/commands').Job =>
      'kind' in r && r.kind === 'reminder'
  )
  return [...(db.reminders ?? []), ...personal]
}
export async function scanDue(
  store: Store,
  rt: Runtime,
  send: () => Promise<'accepted' | 'failed' | 'unknown'>
) {
  const now = () => rt.now().getTime()
  for (const candidate of scheduledRows(store.data)) {
    if (candidate.state !== 'scheduled' || candidate.fireAt > now()) continue
    const update = (
      state: 'sending' | 'cancelled' | 'accepted' | 'failed' | 'unknown',
      attemptId?: string
    ) => {
      const db = clone(store.data)
      const r = scheduledRows(db).find((r) => r.reminderId === candidate.reminderId)!
      Object.assign(r, { state, attemptId, updatedAt: rt.now().toISOString(), version: r.version + 1 })
      store.commit(db, r.familyId, false)
    }
    const read = () => scheduledRows(store.data).find((r) => r.reminderId === candidate.reminderId)!
    if (read().state !== 'scheduled') continue
    update('sending')
    await Promise.resolve()
    const latest = read()
    if (latest.state !== 'sending' || latest.attemptId) continue
    if (!currentReminder(store.data, latest) || now() - latest.fireAt >= 60000 || !rt.templateAvailable) {
      update('cancelled')
      continue
    }
    const attemptId = newId()
    update('sending', attemptId)
    let result: 'accepted' | 'failed' | 'unknown'
    try {
      result = await send()
    } catch {
      result = 'unknown'
    }
    if (read().attemptId === attemptId) update(result, attemptId)
  }
}
