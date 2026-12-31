import { gate } from './gate'
import { mockActivities } from './activity'
import { expireApplications } from './applications'
import {
  invitationInputs,
  cardInputs,
  checkItem,
  inviteInputs,
  reminderInputs,
  transport,
  helpInputs,
  preparationInputs,
  agentInputs,
  CommandError,
  commandBus,
  inputs,
  rosterInputs,
  listInputs,
  noticeRequest,
  manual,
  parse,
  requireVersion,
  safeParse,
  sameScope,
  taskDate,
  taskKey,
  taskSchema,
  type Bus,
  type Group,
  type Input,
  type Saved,
  type Schedule,
  type Task,
  type TaskExtensions,
  type TaskView,
  type WriteAction
} from '@orange/contracts'
import { collaboration } from './collaboration'
import { handoffs, progress, reconcile, settle } from './handoff'
import { replan } from '../../../../../cloudfunctions/family/handoff/transitions'
import { setDone } from '../../../../../cloudfunctions/family/handoff/task-link'
import { clone, Store, initialData } from './store'
import { sources, ownedSource } from './source'
import { parseActivities, parseNotice } from './notice'
import type { Runtime } from './runtime'

import { mockChanges } from './changes'
import { mockPreparation } from './preparation'
import { agents, learningVersion, assignmentConflict, classify, first, record } from './agent'
import { rosters } from './roster'

const tuesday = '2026-12-29'
const wednesday = '2026-12-30'

export function spring(): Task[] {
  const base = {
    familyId: 'A',
    copyId: 'spring',
    updatedAt: '2026-12-29T01:00:00Z',
    done: false,
    doneVersion: 0,
    version: 1,
    childId: 'child-1'
  }
  return [
    {
      taskId: 'a',
      title: '签好春游回执',
      responsibleCaregiverId: 'mom',
      sourceFacts: { date: tuesday, kind: 'deadline', time: '21:00' }
    },
    {
      taskId: 'b',
      title: '装好水壶和遮阳帽',
      responsibleCaregiverId: 'dad',
      homeSchedule: { date: tuesday, precision: 'period', period: '晚上' },
      sourceFacts: { date: wednesday, kind: 'item' }
    },
    {
      taskId: 'c',
      title: '穿运动校服',
      responsibleCaregiverId: 'mom',
      homeSchedule: { date: wednesday, precision: 'period', period: '出门前' },
      sourceFacts: { date: wednesday, kind: 'item' }
    },
    {
      taskId: 'd',
      title: '到学校东门集合',
      responsibleCaregiverId: 'dad',
      sourceFacts: { date: wednesday, kind: 'meeting', time: '07:50', place: '学校东门' }
    }
  ].map((item, order) =>
    parse(taskSchema, { ...base, ...item, order, localItemId: item.taskId, sourceItemId: item.taskId })
  )
}

function project(task: Task, store: Store, runtime: Runtime): TaskView {
  const copy = store.data.copies.find((c) => c.familyId === task.familyId && c.copyId === task.copyId)
  const source = copy && ownedSource(store.data, runtime, task.familyId, copy.sourceId)
  const { children, caregivers } = store.data.rosters[task.familyId]
  const child = children.find((c) => c.childId === task.childId)
  const caregiver = caregivers.find(
    (c) => c.caregiverId === (task.responsibleCaregiverId ?? task.plannedCaregiverId)
  )
  return {
    ...parse(taskSchema, task),
    activity: gate(store.data, task, runtime.actor)?.view,
    help: progress(store.data, runtime, task),
    assignmentConflict: assignmentConflict(store.data, task),
    requiresHandoff:
      !!task.handoffId ||
      task.assignmentState === 'replan' ||
      (!!task.responsibleCaregiverId && transport(classify(task.title))),
    reviewSourceId: source?.sourceId,
    singleChild: children.length === 1,
    childName: child?.nickname,
    childAvatar: child?.avatar,
    caregiverLabel: caregiver?.label,
    caregiverAvatar: caregiver?.avatar
  }
}
function groupTasks(
  tasks: Task[],
  scope: Schedule['scope'],
  viewRevision: number,
  store: Store,
  runtime: Runtime
): Schedule {
  const creating = new Set(
    store.data.copies
      .filter((c) => c.familyId === scope.familyId && c.state === 'creating')
      .map((c) => c.copyId)
  )
  const byDay = new Map<string, Group>()
  for (const t of tasks) {
    if (t.familyId !== scope.familyId || (scope.childId && t.childId !== scope.childId)) continue
    if (t.stopped || (t.copyId && creating.has(t.copyId))) continue
    const date = taskDate(t)
    if (date && date < scope.today && t.done) continue
    const day = !date ? 'unknown' : date < scope.today ? 'overdue' : date
    if (!byDay.has(day)) byDay.set(day, { day, tasks: [] })
    byDay.get(day)!.tasks.push(project(t, store, runtime))
  }
  const groups = Array.from(byDay.keys())
    .sort()
    .map((key) => byDay.get(key)!)
  return {
    offers: store.data.copies
      .filter((c) => c.familyId === scope.familyId && c.snapshotId && !store.data.applied?.includes(c.copyId))
      .map((c) => c.copyId),
    scope,
    viewRevision,
    groups,
    children: store.data.rosters[scope.familyId].children.map((c) => ({ ...c })),
    remaining:
      byDay
        .get(scope.today)
        ?.tasks.filter((t) => !t.done && !['left', 'cancelled'].includes(t.activity?.state ?? '')).length ?? 0
  }
}

export function createSchedule(
  runtime: Runtime,
  seed = spring(),
  extensions: TaskExtensions = manual,
  persist?: (tasks: Task[]) => void,
  shared?: Store
): Bus {
  const store =
    shared ??
    new Store(initialData(seed.map((t) => parse(taskSchema, t)).sort((a, b) => a.order - b.order)), (db) =>
      persist?.(db.tasks)
    )
  runtime.beforeCommand = () => {
    expireApplications(store, runtime.now().getTime())
    settle(store, runtime)
  }
  runtime.memberships = store.data.memberships ??= runtime.memberships
  const receipts = new Map<string, { signature: string; taskId: string; targetId: string }>()
  const revision = (family: string) => store.data.revisions[family] ?? 5
  const key = (family: string, op: string) =>
    JSON.stringify([family, runtime.actor, runtime.session(family).membershipGeneration, op])
  function find(family: string, taskId: string) {
    const task = store.data.tasks.find((t) => t.familyId === family && t.taskId === taskId)
    if (!task || task.stopped) throw new CommandError('FORBIDDEN')
    return task
  }
  function saved(task: Task): Saved {
    return { task: project(task, store, runtime), viewRevision: revision(task.familyId) }
  }
  function commit(task: Task, change?: 'create' | 'choose' | 'details') {
    const db = clone(store.data)
    if (change === 'create') task = first(db, runtime, task, extensions)
    if (change)
      record(
        db,
        runtime,
        task,
        change !== 'details' && task.assignmentSource === 'manual',
        change === 'details'
      )
    const next = parse(taskSchema, task)
    const { tasks } = store.data
    const index = tasks.findIndex((t) => t.familyId === task.familyId && t.taskId === task.taskId)
    const copy = db.tasks
    copy[index < 0 ? copy.length : index] = next
    reconcile(db, runtime.now().getTime())
    store.commit(db, task.familyId)
    return next
  }
  function choose(title: string, person?: string | null): Partial<Task> {
    const proposed = !!person && transport(classify(title))
    return {
      responsibleCaregiverId: proposed ? undefined : (person ?? undefined),
      plannedCaregiverId: proposed ? person! : undefined,
      assignmentState: !person ? 'unassigned' : proposed ? 'proposed' : 'confirmed',
      manualLock: true,
      assignmentSource: 'manual'
    }
  }
  function write(action: WriteAction, input: Input<WriteAction>, staleLearning = false) {
    const { familyId, operationId } = input
    runtime.session(familyId)
    const receiptKey = key(familyId, operationId)
    const signature = JSON.stringify([action, input])
    const original = receipts.get(receiptKey)
    if (original) {
      if (original.signature !== signature) throw new CommandError('IDEMPOTENCY_CONFLICT')
      return saved(find(familyId, original.taskId))
    }
    if (
      'childId' in input &&
      input.childId &&
      !store.data.rosters[familyId].children.some((c) => c.childId === input.childId)
    )
      throw new CommandError('FORBIDDEN')
    if (
      'caregiverId' in input &&
      input.caregiverId &&
      !store.data.rosters[familyId].caregivers.some((c) => c.caregiverId === input.caregiverId)
    )
      throw new CommandError('FORBIDDEN')
    const updatedAt = runtime.now().toISOString()
    let task: Task
    if ('localItemId' in input) {
      const { tasks } = store.data
      const { localItemId, copyId, title, homeSchedule, childId } = input
      if (copyId && !tasks.some((t) => t.familyId === familyId && t.copyId === copyId))
        throw new CommandError('FORBIDDEN')
      const duplicate = tasks.find((t) => taskKey(input) === taskKey(t))
      const taskId = 'local-' + tasks.length
      task =
        duplicate ??
        commit(
          {
            taskId,
            familyId,
            localItemId,
            copyId,
            title,
            childId,
            updatedAt,
            version: 1,
            homeSchedule: homeSchedule ?? { date: runtime.today(), precision: 'day' },
            order: (tasks[tasks.length - 1]?.order ?? -1) + 1,
            done: false,
            doneVersion: 0,
            ...(input.caregiverId !== undefined
              ? {
                  ...choose(title, input.caregiverId),
                  assignmentVersion: 1,
                  temporary: input.intent === 'once' || staleLearning
                }
              : {})
          },
          'create'
        )
    } else {
      task = find(familyId, input.taskId)
      const activity = gate(store.data, task, runtime.actor)
      if (activity && activity.view.state !== 'current') throw new CommandError('REQUEST_CHANGED')
      if ('itemId' in input) {
        const next = checkItem(task, input.itemId, input.expectedVersion, input.done)
        if (next !== task) task = commit({ ...next, updatedAt })
      } else if ('done' in input) {
        if (task.done !== input.done) {
          requireVersion(task.doneVersion, input.expectedVersion)
          if (input.done) extensions.onChange(task, 'completed')
          const next = setDone(task, input.done, input.expectedVersion, updatedAt)
          if (!input.done && task.assignmentSource === 'handoff') replan(next)
          task = commit(next)
        }
      } else if ('intent' in input || 'offline' in input || action === 'assignment.undo') {
        requireVersion(task.version, input.expectedVersion)
        if (
          task.handoffId ||
          task.assignmentState === 'replan' ||
          (task.responsibleCaregiverId && transport(classify(task.title)))
        )
          throw new CommandError('FORBIDDEN')
        let patch: Partial<Task>
        if ('offline' in input) {
          const target = store.data.rosters[familyId].caregivers.find(
            (c) => c.caregiverId === input.caregiverId
          )
          if (
            !target ||
            task.assignmentState !== 'proposed' ||
            task.plannedCaregiverId !== input.caregiverId ||
            (target.memberRef ? input.offline || target.memberRef !== runtime.actor : !input.offline)
          )
            throw new CommandError('FORBIDDEN')
          patch = {
            responsibleCaregiverId: target.caregiverId,
            assignmentState: 'confirmed',
            assignmentSource: 'manual',
            manualLock: true
          }
        } else {
          patch = choose(task.title, 'intent' in input ? input.caregiverId : null)
          patch.temporary = !!(
            task.responsibleCaregiverId ||
            task.plannedCaregiverId ||
            task.manualLock ||
            ('intent' in input && input.intent === 'once')
          )
        }
        extensions.onChange(task, 'assignment')
        task = commit(
          {
            ...task,
            ...patch,
            updatedAt,
            assignmentVersion: (task.assignmentVersion ?? 0) + 1,
            version: task.version + 1
          },
          'choose'
        )
      } else {
        requireVersion(task.version, input.expectedVersion)
        const edit = input as Input<'task.edit'>
        if (
          edit.title &&
          classify(task.title) !== classify(edit.title) &&
          (transport(classify(task.title)) || transport(classify(edit.title))) &&
          (task.plannedCaregiverId ||
            task.responsibleCaregiverId ||
            task.handoffId ||
            task.assignmentState === 'replan')
        )
          throw new CommandError('FORBIDDEN')
        extensions.onChange(task, 'details')
        task = commit(
          {
            ...task,
            title: edit.title ?? task.title,
            updatedAt,
            version: task.version + 1,
            detailsVersion: (task.detailsVersion ?? 0) + 1,
            childId: edit.childId === undefined ? task.childId : (edit.childId ?? undefined),
            homeSchedule:
              edit.homeSchedule === undefined ? task.homeSchedule : (edit.homeSchedule ?? undefined)
          },
          'details'
        )
      }
    }
    receipts.set(receiptKey, {
      signature,
      taskId: task.taskId,
      targetId: 'localItemId' in input ? input.localItemId : input.taskId
    })
    return saved(task)
  }
  const bus = commandBus({
    ...mockActivities(store, runtime),
    ...collaboration(store, runtime, extensions),
    ...handoffs(store, runtime, extensions),
    ...agents(store, runtime),
    ...mockPreparation(store, runtime),
    ...mockChanges(store, runtime),
    ...sources(store, runtime, extensions),
    ...rosters(store, runtime, extensions),
    'notice.parseActivities': (input) => parseActivities(runtime, input),
    'notice.parse': (input) => parseNotice(runtime, input),
    'sharing.capabilities': async () => ({ list: true, activity: true, help: true }),
    'chat.clock': async () => runtime.now().getTime(),
    'session.open': () => runtime.run(() => runtime.reopen(), false, 'card'),
    'family.select': (input) => runtime.run(() => runtime.select(input.familyId), true, 'card'),
    'operation.status': ({ familyId, operationId, targetId }) =>
      runtime.run(() => {
        runtime.session(familyId)
        const receipt = receipts.get(key(familyId, operationId))
        if (!receipt) return null
        if (receipt.targetId !== targetId) throw new CommandError('FORBIDDEN')
        return saved(find(familyId, receipt.taskId))
      }),
    'schedule.list': ({ familyId, childId, knownScope, knownRevision }) =>
      runtime.run(() => {
        const { timezone } = runtime.session(familyId)
        if (childId && !store.data.rosters[familyId].children.some((c) => c.childId === childId))
          throw new CommandError('FORBIDDEN')
        const scope = { familyId, childId, timezone, today: runtime.today() }
        const viewRevision = revision(familyId)
        return !store.data.tasks.some(
          (t) => t.familyId === familyId && (t.handoffId || store.data.activityTasks?.[t.taskId])
        ) &&
          knownRevision === viewRevision &&
          sameScope(knownScope, scope)
          ? { scope, viewRevision }
          : groupTasks(store.data.tasks, scope, viewRevision, store, runtime)
      }),
    'task.create': (input) => {
      const version = learningVersion(store.data, input.familyId)
      return runtime.run(
        () => write('task.create', input, version !== learningVersion(store.data, input.familyId)),
        true
      )
    },
    'assignment.confirm': (input) => runtime.run(() => write('assignment.confirm', input), true),
    'assignment.undo': (input) => runtime.run(() => write('assignment.undo', input), true),
    'assignment.choose': (input) => runtime.run(() => write('assignment.choose', input), true),
    'task.edit': (input) => runtime.run(() => write('task.edit', input), true),
    'task.check': (input) => runtime.run(() => write('task.check', input), true),
    'task.setDone': (input) => runtime.run(() => write('task.setDone', input), true)
  })
  const schemas = {
    ...invitationInputs,
    ...cardInputs,
    ...inviteInputs,
    ...reminderInputs,
    ...helpInputs,
    ...agentInputs,
    ...preparationInputs,
    'notice.parseActivities': noticeRequest,
    ...inputs,
    ...rosterInputs,
    ...listInputs,
    'notice.parse': noticeRequest
  }
  return {
    async call(action, input) {
      if (!Object.prototype.hasOwnProperty.call(schemas, action)) throw new CommandError('UNAVAILABLE')
      const result = safeParse(schemas[action], input)
      if (!result.success) throw new CommandError('INVALID_INPUT')
      return bus.call(action, result.output as typeof input)
    }
  }
}
