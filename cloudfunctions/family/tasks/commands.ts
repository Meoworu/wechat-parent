import { inspect } from '../activity/gate'
import { progress, reconcileHelp, bundleKey, stopHelp, type Bundle } from '../handoff/invalidate'
import { first, evidence, handoffChanged } from '../agent/assignment'
import { invalidate } from '../reminders/commands'
import {
  checkItem,
  classify,
  transport,
  parse,
  taskSchema,
  requireVersion,
  sameScope,
  taskDate,
  type Task,
  type TaskView,
  type Input,
  type Group,
  type WriteAction,
  type Handlers
} from '@orange/contracts'
import { setDone } from '../handoff/task-link'
import { ensure, key, member, receiptKey, type Context, type Home, type Tx } from '../core/cloudbase'
import { currentTask } from '../roster/commands'
export const todayAt = (ms: number) => new Date(ms + 28800000).toISOString().slice(0, 10)
export const taskIdFor = (familyId: string, local: string, copyId = '') =>
  key('task', familyId, copyId, local)
export type Row = {
  activityId?: string
  trip?: import('@orange/contracts').Trip
  kind: 'task'
  familyId: string
  task: Task
  barrier?: number
  learning?: string
  author?: string
  generation?: number
  source?: string
}
// 纠错和忘记后，旧编辑页必须重新核对。打卡使用独立 doneVersion，不受影响。
function guardVersion(h: Home, row: Row) {
  const barrier = h.agent?.barrier ?? 0
  row.task.version += barrier - (row.barrier ?? 0)
  row.barrier = barrier
  return currentTask(h, row.task)
}
export async function find(tx: Tx, h: Home, id: string) {
  const row = await tx.get<Row>(id)
  ensure(row?.kind === 'task' && !row.task.stopped && row.familyId === h.familyId && row.task.taskId === id)
  ensure(!row.task.copyId || !h.creating?.includes(row.task.copyId))
  // 版本修正只作用于读取投影，避免只读查询改动事务缓存。
  const current = { ...row, task: { ...row.task } }
  guardVersion(h, current)
  return current
}
function project(h: Home, row: Row, actor: string): TaskView {
  const t = row.task,
    { children, caregivers } = h.roster
  const child = children.find((c) => c.childId === t.childId)
  const person = caregivers.find((c) => c.caregiverId === (t.responsibleCaregiverId ?? t.plannedCaregiverId))
  return {
    ...t,
    childName: child?.nickname,
    childAvatar: child?.avatar,
    singleChild: children.length === 1,
    caregiverLabel: person?.label,
    caregiverAvatar: person?.avatar,
    reviewSourceId:
      actor === row.author && member(h, actor).membershipGeneration === (row.generation ?? 1)
        ? row.source
        : undefined,
    requiresHandoff:
      !!t.handoffId ||
      t.assignmentState === 'replan' ||
      (!!t.responsibleCaregiverId && transport(classify(t.title)))
  }
}
function assign(title: string, id?: string | null): Partial<Task> {
  const planned = !!id && transport(classify(title))
  return {
    plannedCaregiverId: planned ? id! : undefined,
    responsibleCaregiverId: planned ? undefined : (id ?? undefined),
    assignmentState: !id ? 'unassigned' : planned ? 'proposed' : 'confirmed',
    manualLock: true,
    assignmentSource: 'manual'
  }
}
export function taskCommands(ctx: Context): Partial<Handlers> {
  const { db, access, actorId, extensions, now } = ctx
  function write(action: WriteAction, x: Input<WriteAction>) {
    return ctx.write(action, x, async (tx, h, prior) => {
      const { familyId } = h,
        updatedAt = new Date(now()).toISOString()
      const saved = (row: Row, changed = false) => ({
        id: row.task.taskId,
        changed,
        value: { task: project(h, row, actorId), viewRevision: h.viewRevision + Number(changed) }
      })
      if (prior) return saved(await find(tx, h, prior.resultId))
      if ('childId' in x && x.childId) ensure(h.roster.children.some((c) => c.childId === x.childId))
      if ('caregiverId' in x && x.caregiverId)
        ensure(h.roster.caregivers.some((c) => c.caregiverId === x.caregiverId))
      let row: Row
      if ('localItemId' in x) {
        const { localItemId, title, homeSchedule, childId, copyId } = x
        if (copyId) {
          const copy = await tx.get<{ familyId: string; copyId: string; state: string }>(copyId)
          ensure(copy?.copyId === copyId && copy.familyId === familyId && copy.state === 'ready')
        }
        ensure(!copyId || !localItemId.startsWith('prep_'), 'INVALID_INPUT')
        const taskId = taskIdFor(familyId, localItemId, copyId)
        if (await tx.get(taskId)) return saved(await find(tx, h, taskId))

        const task: Task = {
          familyId,
          taskId,
          title,
          localItemId,
          copyId,
          childId,
          homeSchedule: homeSchedule ?? { precision: 'day', date: todayAt(now()) },
          version: 1,
          done: false,
          doneVersion: 0,
          updatedAt,
          order: h.order++,
          ...(x.caregiverId !== undefined
            ? { ...assign(title, x.caregiverId), assignmentVersion: 1, temporary: x.intent === 'once' }
            : {})
        }
        row = { kind: 'task', familyId, task, barrier: h.agent?.barrier }
        first(ctx, tx, h, task)
        if (task.assignmentSource === 'automatic' || task.manualLock)
          await evidence(tx, h, row, now(), action)
      } else {
        row = await find(tx, h, x.taskId)
        if (row.activityId)
          ensure(
            (await inspect({ key }, tx, row.activityId, x.taskId, actorId, h)).view.state === 'current',
            'REQUEST_CHANGED'
          )
        const t = row.task
        if ('itemId' in x) {
          row.task = checkItem(t, x.itemId, x.expectedVersion, x.done)
          if (row.task === t) return saved(row)
          row.task.updatedAt = updatedAt
          await tx.put(t.taskId, row)
          return { ...saved(row, true), agent: false }
        }
        if ('done' in x) {
          if (x.done === t.done) return saved(row)
          row.task = setDone(t, x.done, x.expectedVersion, updatedAt)
          if (x.done) {
            extensions.onChange(t, 'completed')
            await handoffChanged(tx, row.task)
          }
        } else {
          requireVersion(t.version, x.expectedVersion)
          const locked = !!t.handoffId || t.assignmentState === 'replan'
          if (action === 'task.edit') {
            const edit = x as Input<'task.edit'>
            if (
              edit.title &&
              classify(edit.title) !== classify(t.title) &&
              (transport(classify(edit.title)) || transport(classify(t.title)))
            )
              ensure(!locked && !t.plannedCaregiverId && !t.responsibleCaregiverId)
            t.title = edit.title ?? t.title
            if (edit.homeSchedule !== undefined) t.homeSchedule = edit.homeSchedule ?? undefined
            if (edit.childId !== undefined) t.childId = edit.childId ?? undefined
            t.detailsVersion = (t.detailsVersion ?? 0) + 1
            extensions.onChange(t, 'details')
          } else {
            ensure(!locked && !(t.responsibleCaregiverId && transport(classify(t.title))))
            if ('offline' in x) {
              const person = h.roster.caregivers.find((c) => c.caregiverId === x.caregiverId)
              ensure(
                person &&
                  t.assignmentState === 'proposed' &&
                  t.plannedCaregiverId === x.caregiverId &&
                  (person.memberRef ? person.memberRef === actorId && !x.offline : x.offline)
              )
              t.responsibleCaregiverId = x.caregiverId
              t.assignmentState = 'confirmed'
              t.manualLock = true
              t.assignmentSource = 'manual'
            } else {
              const replacing = !!(t.plannedCaregiverId || t.responsibleCaregiverId || t.manualLock)
              Object.assign(t, assign(t.title, 'intent' in x ? x.caregiverId : null))
              t.temporary = replacing || ('intent' in x && x.intent === 'once')
            }
            t.assignmentVersion = (t.assignmentVersion ?? 0) + 1
            extensions.onChange(t, 'assignment')
          }
          await evidence(tx, h, row, now(), action)
          t.version++
          t.updatedAt = updatedAt
        }
      }
      if (!('localItemId' in x) && action !== 'task.create') await invalidate(tx, row.task.taskId, now())
      if (row.task.handoffId) await stopHelp(tx, h, row.task, now())
      row.task = parse(taskSchema, row.task)
      await tx.put(row.task.taskId, row)
      return saved(row, true)
    })
  }
  return {
    'task.create': (x) => write('task.create', x),
    'task.edit': (x) => write('task.edit', x),
    'task.check': (x) => write('task.check', x),
    'task.setDone': (x) => write('task.setDone', x),
    'assignment.choose': (x) => write('assignment.choose', x),
    'assignment.confirm': (x) => write('assignment.confirm', x),
    'assignment.undo': (x) => write('assignment.undo', x),
    'operation.status': (x) =>
      db.run(async (tx) => {
        const h = await access(tx, x.familyId)
        const r = await tx.get<{ expiresAt: number; generation: number; targetId: string; resultId: string }>(
          receiptKey(actorId, x)
        )
        if (!r || r.expiresAt <= now()) return null
        ensure(r.targetId === x.targetId && r.generation === member(h, actorId).membershipGeneration)
        return { task: project(h, await find(tx, h, r.resultId), actorId), viewRevision: h.viewRevision }
      }),
    'schedule.list': async ({ familyId, childId, knownScope, knownRevision }) => {
      for (let retry = 0; ; retry++) {
        const h = await db.run((tx) => access(tx, familyId))
        const scope = { familyId, childId, timezone: 'Asia/Shanghai', today: todayAt(now()) },
          viewRevision = h.viewRevision
        if (childId) ensure(h.roster.children.some((c) => c.childId === childId))
        const active = new Map<string, Bundle>()
        for (const id of h.handoffs ?? []) {
          const bundle = await reconcileHelp(db, bundleKey(id), now())
          if (bundle) active.set(id, bundle)
        }
        if (
          !h.hasActivities &&
          !h.handoffs?.length &&
          knownRevision === viewRevision &&
          sameScope(knownScope, scope)
        )
          return { scope, viewRevision }
        const rows = await db.query<Row>({ familyId, kind: 'task' })
        if ((await db.run((tx) => access(tx, familyId))).viewRevision !== viewRevision) {
          ensure(retry < 2, 'STALE_VERSION')
          continue
        }
        const days = new Map<string, Group>()
        for (const row of rows.sort((a, b) => a.task.order - b.task.order)) {
          const t = guardVersion(h, row),
            date = taskDate(t)
          if (
            t.stopped ||
            (t.copyId && h.creating?.includes(t.copyId)) ||
            t.familyId !== familyId ||
            (childId && t.childId !== childId) ||
            (date && date < scope.today && t.done)
          )
            continue
          const day = !date ? 'unknown' : date < scope.today ? 'overdue' : date
          if (!days.has(day)) days.set(day, { day, tasks: [] })
          const b = t.handoffId && active.get(t.handoffId)
          const activity = row.activityId
            ? await db.run(
                async (tx) =>
                  (await inspect({ key }, tx, row.activityId!, t.taskId, actorId, await access(tx, familyId)))
                    .view
              )
            : undefined
          days
            .get(day)!
            .tasks.push({
              ...project(h, row, actorId),
              activity,
              ...(b ? { help: progress(h, t, b, actorId, now()) } : {})
            })
        }
        return {
          scope,
          viewRevision,
          groups: [...days.keys()].sort().map((k) => days.get(k)!),
          remaining:
            days
              .get(scope.today)
              ?.tasks.filter((t) => !t.done && !['left', 'cancelled'].includes(t.activity?.state ?? ''))
              .length ?? 0,
          offers: h.offers,
          children: h.roster.children
        }
      }
    }
  }
}
