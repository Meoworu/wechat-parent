import {
  CommandError,
  bandAt,
  rangeKey,
  requireVersion,
  transport,
  type AgentDraft,
  type Handlers,
  type Input,
  type Kind,
  type Memory,
  type Policy,
  type PreviewDecision,
  type Range,
  type Task,
  type TaskExtensions
} from '@orange/contracts'
import { clone, type Database, type Store } from './store'
import type { Runtime } from './runtime'

// 模拟端只保留虚构的结构化记录。真实决策包和测试输入不参与小程序构建。
type RecordRow = Omit<Memory['records'][number], 'canCorrect'>
export interface AgentState {
  preferences?: Memory['preferences']
  generations?: Record<string, string>
  learningVersion?: number
  learningPaused: boolean
  autoEnabled: boolean
  policies: Policy[]
  records: RecordRow[]
  unavailable: { caregiverId: string; startAt: number; endAt: number }[]
}
function generation(db: Database, id: string, actorId: string) {
  const generation = db.memberships?.find(
    (m) => m.familyId === id && m.actorId === actorId && m.state === 'active'
  )?.membershipGeneration
  return generation ? JSON.stringify([actorId, generation]) : undefined
}
function state(db: Database, id: string): AgentState {
  const data = db.agents?.[id]
  if (!data) return { learningPaused: false, autoEnabled: false, policies: [], records: [], unavailable: [] }
  const valid = (key?: string) => {
    if (!key) return true
    const p = person(db, id, key)
    if (!p) return false
    if (!p.memberRef) return !data.generations?.[key]
    const current = generation(db, id, p.memberRef)
    return !!current && (data.generations?.[key] ?? current) === current
  }
  return {
    ...data,
    policies: data.policies.filter((p) => valid(p.caregiverId)),
    records: data.records.filter((r) => valid(r.caregiverId)),
    unavailable: data.unavailable.filter((u) => valid(u.caregiverId))
  }
}
function persist(db: Database, id: string, s: AgentState) {
  s.generations = {}
  for (const p of db.rosters[id].caregivers) {
    if (p.memberRef) s.generations[p.caregiverId] = generation(db, id, p.memberRef) ?? 'inactive'
  }
  ;(db.agents ??= {})[id] = s
}
export function retire(db: Database, id: string, key: string, child: boolean) {
  const s = state(db, id)
  s.policies = s.policies.filter((p) => (child ? p.scope.childId : p.caregiverId) !== key)
  s.records = s.records.filter((r) => (child ? r.scope.childId : r.caregiverId) !== key)
  if (child) s.preferences = s.preferences?.filter((p) => p.childId !== key)
  if (!child) s.unavailable = s.unavailable.filter((u) => u.caregiverId !== key)
  persist(db, id, s)
}
export const learningVersion = (db: Database, id: string) => db.agents?.[id]?.learningVersion ?? 0
const revision = (db: Database, id: string) => db.revisions[id] ?? 5
const person = (db: Database, id: string, c?: string) =>
  db.rosters[id].caregivers.find((p) => p.caregiverId === c)
const alive = (r: RecordRow, now: number) => r.observedAt + 30 * 86400000 > now
const forbidden = (): never => {
  throw new CommandError('FORBIDDEN')
}
import { classify } from '@orange/contracts'
export { classify }
function context(db: Database, id: string, d: AgentDraft) {
  const children = db.rosters[id].children
  const childId = d.childId ?? (children.length === 1 ? children[0].childId : undefined)
  if (childId && !children.some((c) => c.childId === childId)) forbidden()
  const taskKind = classify(d.title)
  const plan = d.homeSchedule
  const at = plan?.precision === 'minute' ? Date.parse(plan.date + 'T' + plan.time + ':00+08:00') : undefined
  let scope: Range | undefined
  if (childId && taskKind !== 'transport' && taskKind !== 'other' && !d.pending && plan && at !== undefined) {
    const day = new Date(plan.date + 'T00:00:00Z').getUTCDay()
    scope = {
      childId,
      taskKind,
      dayKind: day === 0 || day === 6 ? 'weekend' : 'weekday',
      timeBand: bandAt(Number(plan.precision === 'minute' && plan.time.slice(0, 2)))
    }
  }
  return { scope, at, taskKind }
}
export function taskDraft(t: Task): AgentDraft {
  const f = t.sourceFacts
  const homeSchedule =
    t.homeSchedule ??
    (f?.date && f.time && f.kind !== 'deadline'
      ? { precision: 'minute' as const, date: f.date, time: f.time }
      : undefined)
  return { title: t.title, childId: t.childId, homeSchedule, pending: !!f?.pending }
}
function explain(db: Database, rt: Runtime, id: string): Memory {
  const { role, actorId } = rt.session(id)
  const canManage = role === 'owner'
  const now = rt.now().getTime()
  const data = state(db, id)
  return clone({
    revision: revision(db, id),
    canManage,
    learningPaused: data.learningPaused,
    autoEnabled: data.autoEnabled,
    preferences: data.preferences,
    policies: data.policies.filter((p) => !p.validUntil || p.validUntil > now),
    records: data.records
      .filter((r) => alive(r, now))
      .map((r) => ({ ...r, canCorrect: canManage || person(db, id, r.caregiverId)?.memberRef === actorId })),
    unavailable: data.unavailable
      .filter((u) => person(db, id, u.caregiverId)?.memberRef === actorId && u.endAt > now)
      .map(({ startAt, endAt }) => ({ startAt, endAt }))
  })
}
function conflict(db: Database, id: string, d: AgentDraft, caregiverId: string, taskId?: string) {
  const { at, taskKind } = context(db, id, d)
  if (at === undefined) return false
  const margin = transport(taskKind) ? 900000 : 0
  if (
    state(db, id).unavailable.some(
      (u) => u.caregiverId === caregiverId && u.startAt < at + (margin || 1) && u.endAt > at - margin
    )
  )
    return true
  return db.tasks.some((t) => {
    if (
      t.familyId !== id ||
      t.done ||
      t.taskId === taskId ||
      !transport(classify(t.title)) ||
      (t.responsibleCaregiverId ?? t.plannedCaregiverId) !== caregiverId
    )
      return false
    const other = context(db, id, taskDraft(t)).at
    return other !== undefined && Math.abs(at - other) < margin + 900000
  })
}
export function assignmentConflict(db: Database, t: Task) {
  const id = t.responsibleCaregiverId ?? t.plannedCaregiverId
  return !!id && !t.done && conflict(db, t.familyId, taskDraft(t), id, t.taskId)
}
export function preview(db: Database, rt: Runtime, id: string, d: AgentDraft, task?: Task): PreviewDecision {
  const canManage = rt.session(id).role === 'owner'
  if (!rt.agentAvailable) throw new CommandError('MANUAL_AVAILABLE')
  const { scope, taskKind } = context(db, id, d)
  const result: PreviewDecision = {
    decision: 'none',
    persisted: false,
    canManage,
    scope,
    familyRevision: revision(db, id),
    reason: scope ? 'NO_EVIDENCE' : 'NEEDS_REVIEW',
    confirmedCount: 0,
    requiresHandoverConfirmation: transport(taskKind)
  }
  if (
    task &&
    (task.done ||
      task.manualLock ||
      task.plannedCaregiverId ||
      task.responsibleCaregiverId ||
      task.handoffId ||
      task.assignmentState === 'replan')
  )
    return { ...result, decision: 'keep', reason: task.handoffId ? 'HANDOFF_ACTIVE' : 'MANUAL_LOCK' }
  if (!scope) return result
  const rows = state(db, id)
    .records.filter((r) => rangeKey(r.scope) === rangeKey(scope) && alive(r, rt.now().getTime()))
    .sort((a, b) => b.observedAt - a.observedAt || a.taskId.localeCompare(b.taskId))
  const confirmed = rows.filter((r) => r.confirmed).slice(0, 3)
  const streak = confirmed.length === 3 && confirmed.every((r) => r.caregiverId === confirmed[0].caregiverId)
  const data = state(db, id)
  const policies = data.policies.filter(
    (p) => rangeKey(p.scope) === rangeKey(scope) && (!p.validUntil || p.validUntil > rt.now().getTime())
  )
  if (policies.length > 1) return { ...result, reason: 'NEEDS_REVIEW' }
  const rule = policies[0]
  const candidate = person(db, id, rule?.caregiverId ?? (streak ? confirmed : rows)[0]?.caregiverId)
  if (!candidate) return result
  if (conflict(db, id, d, candidate.caregiverId, task?.taskId)) return { ...result, reason: 'UNAVAILABLE' }
  const automatic = data.autoEnabled && (rule?.mode === 'fixed' || (rule?.mode === 'habit' && streak))
  const decision = automatic ? (transport(taskKind) ? 'propose' : 'assign') : 'suggest'
  return {
    ...result,
    decision,
    label: candidate.label,
    avatar: candidate.avatar,
    plannedCaregiverId: candidate.caregiverId,
    responsibleCaregiverId: decision === 'assign' ? candidate.caregiverId : undefined,
    confirmedCount: confirmed.length,
    reason: rule?.caregiverId ? 'EXPLICIT_POLICY' : streak ? 'RECENT_THREE' : 'LAST_SELECTED'
  }
}
export function record(db: Database, rt: Runtime, t: Task, manual: boolean, details = false) {
  const id = t.familyId
  const s = state(db, id)
  const old = s.records.find((r) => r.taskId === t.taskId)
  const now = rt.now().getTime()
  if (details && old) {
    const { scope } = context(db, id, taskDraft(t))
    if (scope && rangeKey(scope) === rangeKey(old.scope)) return
  }
  s.records = s.records.filter((r) => r.taskId !== t.taskId && alive(r, now))
  const caregiverId = t.responsibleCaregiverId ?? t.plannedCaregiverId
  if (manual && rt.agentAvailable && !s.learningPaused && caregiverId && !t.temporary) {
    const { scope } = context(db, id, taskDraft(t))
    if (scope)
      s.records.push({
        scope,
        taskId: t.taskId,
        caregiverId,
        observedAt: old?.observedAt ?? now,
        confirmed: !!t.responsibleCaregiverId
      })
  }
  persist(db, id, s)
}
export function first(db: Database, rt: Runtime, task: Task, extensions: TaskExtensions): Task {
  if (!rt.agentAvailable || task.manualLock || task.plannedCaregiverId || task.responsibleCaregiverId)
    return task
  rt.session(task.familyId)
  let result: PreviewDecision
  try {
    const { plannedCaregiverId } = extensions.firstAssignment({
      familyId: task.familyId,
      taskId: task.taskId
    })
    if (plannedCaregiverId && person(db, task.familyId, plannedCaregiverId))
      return { ...task, plannedCaregiverId, assignmentState: 'proposed' }
    result = preview(db, rt, task.familyId, taskDraft(task))
  } catch (error) {
    if (error instanceof CommandError && error.code !== 'MANUAL_AVAILABLE' && error.code !== 'UNAVAILABLE')
      throw error
    return task
  }
  if (result.decision !== 'assign' && result.decision !== 'propose') return task
  return {
    ...task,
    childId: result.scope?.childId,
    assignmentVersion: 1,
    assignmentSource: 'automatic',
    assignmentState: result.decision === 'assign' ? 'confirmed' : 'proposed',
    plannedCaregiverId: result.plannedCaregiverId,
    responsibleCaregiverId: result.responsibleCaregiverId
  }
}
type Action =
  | 'preparation.preference'
  | 'memory.correct'
  | 'memory.forget'
  | 'settings.update'
  | 'policy.set'
  | 'availability.set'
export function agents(store: Store, rt: Runtime): Partial<Handlers> {
  function update<K extends Action>(action: K, x: Input<K>, apply: (s: AgentState, db: Database) => void) {
    return store.write(rt, action, x, (db) => {
      const { familyId: id } = x
      const { role } = rt.session(id)
      if (role !== 'owner' && action !== 'memory.correct' && action !== 'availability.set') forbidden()
      requireVersion(revision(db, id), x.expectedVersion)
      const s = state(db, id)
      apply(s, db)
      persist(db, id, s)
      // 旧页上的分工操作必须重新核对，打卡沿用独立 doneVersion。
      if (action === 'memory.correct' || action === 'memory.forget' || action === 'settings.update') {
        s.learningVersion = (s.learningVersion ?? 0) + 1
        for (const task of db.tasks) if (task.familyId === id) task.version++
      }
    })
  }
  return {
    'assignment.preview': (x) =>
      rt.run(() => {
        const { familyId: id } = x
        rt.session(id)
        if ('draft' in x) return preview(store.data, rt, id, x.draft)
        const task = store.data.tasks.find((t) => t.familyId === id && t.taskId === x.taskId) ?? forbidden()
        return preview(store.data, rt, id, taskDraft(task), task)
      }),
    'preparation.preference': (x) =>
      update('preparation.preference', x, (s, db) => {
        const { childId, scene, action, title } = x
        if (!db.rosters[x.familyId].children.some((c) => c.childId === childId)) forbidden()
        s.preferences = (s.preferences ?? []).filter(
          (p) => p.childId !== childId || p.scene !== scene || p.action !== action
        )
        if (title) s.preferences.push({ childId, scene, action, title })
      }),
    'settings.update': (x) =>
      update('settings.update', x, (s) => {
        if (x.autoEnabled !== undefined) s.autoEnabled = x.autoEnabled
        if (x.learningPaused !== undefined) s.learningPaused = x.learningPaused
      }),
    'policy.set': (x) =>
      update('policy.set', x, (s, db) => {
        const { familyId, scope, mode, caregiverId, validUntil } = x
        if (
          !db.rosters[familyId].children.some((c) => c.childId === scope.childId) ||
          (caregiverId && !person(db, familyId, caregiverId))
        )
          forbidden()
        if (
          (mode === 'fixed' && !caregiverId) ||
          (mode === 'habit' && caregiverId) ||
          (validUntil !== undefined && validUntil <= rt.now().getTime())
        )
          throw new CommandError('INVALID_INPUT')
        s.policies = s.policies.filter((p) => rangeKey(p.scope) !== rangeKey(scope))
        s.policies.push({ scope, mode, caregiverId, validUntil })
      }),
    'availability.set': (x) =>
      update('availability.set', x, (s, db) => {
        const { familyId, startAt, endAt } = x
        const self = db.rosters[familyId].caregivers.find((c) => c.memberRef === rt.actor) ?? forbidden()
        if (startAt >= endAt) throw new CommandError('INVALID_INPUT')
        const { caregiverId } = self
        s.unavailable = s.unavailable.filter(
          (u) => u.caregiverId !== caregiverId || u.startAt !== startAt || u.endAt !== endAt
        )
        if (!x.remove) s.unavailable.push({ caregiverId, startAt, endAt })
      }),
    'memory.explain': (x) => rt.run(() => explain(store.data, rt, x.familyId)),
    'memory.forget': (x) =>
      update('memory.forget', x, (s, db) => {
        const { scope } = x
        for (const task of db.tasks) {
          if (task.familyId !== x.familyId || task.assignmentSource !== 'automatic') continue
          const prior = context(db, x.familyId, taskDraft(task)).scope
          if (!scope || !prior || rangeKey(prior) === rangeKey(scope)) delete task.assignmentSource
        }
        if (scope) {
          if (!db.rosters[x.familyId].children.some((c) => c.childId === scope.childId)) forbidden()
          s.records = s.records.filter((r) => rangeKey(r.scope) !== rangeKey(scope))
          s.policies = s.policies.filter((p) => rangeKey(p.scope) !== rangeKey(scope))
        } else {
          if (db.defaults) delete db.defaults[x.familyId]
          s.preferences = []
          s.records = []
          s.policies = []
          s.autoEnabled = false
        }
      }),
    'memory.correct': (x) =>
      update('memory.correct', x, (s, db) => {
        if (!explain(db, rt, x.familyId).records.some((r) => r.taskId === x.taskId && r.canCorrect))
          forbidden()
        s.records = s.records.filter((r) => r.taskId !== x.taskId)
      })
  }
}
