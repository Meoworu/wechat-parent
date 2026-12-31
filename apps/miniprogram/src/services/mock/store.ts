import {
  taskInstant,
  type ReminderRecord,
  type Invitation,
  CommandError,
  type DraftLink,
  type Membership,
  type Roster,
  type FamilyCopy,
  type Snapshot,
  type Source,
  type Task,
  type Write
} from '@orange/contracts'
import { gate } from './gate'
import type { Runtime } from './runtime'

import { digest } from '../../../../../cloudfunctions/family/handoff/links'
import { defaultRoster } from './default-roster'

export interface Database {
  confirmedChanges?: Record<string, { copyId: string; due: number }>
  activities?: Record<string, object>
  trips?: Record<string, import('@orange/contracts').Trip>
  defaults?: Record<string, import('@orange/contracts').Trip>
  activityTasks?: Record<string, string>
  profiles?: Record<string, import('@orange/contracts').FamilyProfile>
  childrenVersion?: Record<string, number>
  identityPrompt?: Record<string, 'new' | 'skipped'>
  receipts?: Record<
    string,
    { payloadDigest: string; generation: number; expiresAt: number; resultId?: string }
  >
  applied?: string[]
  help?: import('./handoff').HelpData
  reminders?: ReminderRecord[]
  general?: import('../../../../../cloudfunctions/family/invites/state').GeneralInvite[]
  invitations?: Invitation[]
  inviteAttempts?: { key: string; signature: string; due?: number }[]
  agents?: Record<string, import('./agent').AgentState>
  rosters: Record<string, Roster>
  tasks: Task[]
  sources: Source[]
  draftLinks?: DraftLink[]
  memberships?: Membership[]
  cards: (Snapshot & {
    ref: string
    due?: number
    disclosureVersion?: 1
    generation?: number
    stableKeys?: string[]
    claims?: import('@orange/contracts').FirstRow[]
  })[]
  copies: (FamilyCopy & {
    followDecisions?: import('@orange/contracts').Suggestion[]
    cancelled?: boolean
    preparation?: import('@orange/contracts').PreparationDraft
    intent?: {
      actorId: string
      generation: number
      operationId: string
      alias?: string
      plans?: import('@orange/contracts').ClaimPlan[]
    }
    lines?: import('@orange/contracts').Line[]
  })[]
  revisions: Record<string, number>
}
export function initialData(tasks: Task[]): Database {
  const count = tasks.some((t) => t.childId === 'child-2')
    ? 2
    : tasks.some((t) => t.childId === 'child-1')
      ? 1
      : 0
  return {
    tasks,
    identityPrompt: { A: 'new', B: 'new', C: 'new' },
    rosters: { A: defaultRoster('A', count), B: defaultRoster('B', 0), C: defaultRoster('C', 0) },
    sources: [],
    cards: [],
    copies: [],
    revisions: {}
  }
}
export const clone = <T>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)))

export function currentReminder(db: Database, r: ReminderRecord) {
  const t = db.tasks.find((t) => t.familyId === r.familyId && t.taskId === r.taskId)
  const g = gate(db, r, r.actorId, !!r.personalId)
  if (g && (!r.activityToken || r.activityToken !== g.token)) return false
  if (r.personalId) return !!g?.token && !(db.activities?.[r.personalId] as { done?: boolean })?.done
  return (
    !!t &&
    !t.done &&
    !t.stopped &&
    !!t.responsibleCaregiverId &&
    (t.assignmentVersion ?? 0) === r.assignmentVersion &&
    taskInstant(t) === r.taskAt &&
    db.rosters[r.familyId].caregivers.some(
      (c) => c.caregiverId === t.responsibleCaregiverId && c.memberRef === r.actorId
    ) &&
    db.memberships?.some(
      (m) =>
        m.familyId === r.familyId &&
        m.state === 'active' &&
        m.actorId === r.actorId &&
        m.membershipGeneration === r.membershipGeneration
    )
  )
}
// 每次写操作在独立快照上完成，本机存储成功后再对其他模拟成员可见。
export class Store {
  private receipts = new Map<string, { signature: string; generation: number; result: unknown }>()
  constructor(
    public data: Database,
    private persist?: (data: Database) => void
  ) {}
  commit(next: Database, familyId: string, visibleChange = true) {
    if (visibleChange) next.revisions = { ...next.revisions, [familyId]: (next.revisions[familyId] ?? 5) + 1 }
    // 多个模拟客户端共用同一份成员关系，避免快照提交后仍持有旧身份。
    const shared = this.data.memberships
    next.memberships ??= shared
    for (const r of next.reminders ?? []) {
      if ((r.state === 'scheduled' || r.state === 'sending') && !currentReminder(next, r)) {
        r.state = 'cancelled'
        r.version++
        r.updatedAt =
          next.tasks.find((t) => t.familyId === r.familyId && t.taskId === r.taskId)?.updatedAt ?? r.updatedAt
      }
    }
    this.persist?.(next)
    if (shared && next.memberships && shared !== next.memberships) {
      for (const m of next.memberships) {
        const old = shared.find((x) => x.actorId === m.actorId && x.familyId === m.familyId)
        if (old) Object.assign(old, m)
        else shared.push(m)
      }
      next.memberships = shared
    }
    this.data = next
  }
  write<T>(runtime: Runtime, action: string, input: Write, apply: (db: Database) => T) {
    return runtime.run(() => {
      const { familyId, operationId } = input
      const { actorId, membershipGeneration } = runtime.session(familyId)
      const key = digest([actorId, familyId, operationId])
      const signature = digest([action, input])
      const now = runtime.now().getTime()
      const durable = /^(family\.|child\.|caregiver\.|member\.|invite\.)/.test(action)
      const saved = this.data.receipts?.[key]
      if (saved && saved.expiresAt > now) {
        if (saved.generation !== membershipGeneration) throw new CommandError('FORBIDDEN')
        if (saved.payloadDigest !== signature) throw new CommandError('IDEMPOTENCY_CONFLICT')
        if (!saved.resultId) return undefined as T
        const value = this.receipts.get(key)
        if (!value) throw new CommandError('CHECK_STATUS')
        return clone(value.result as T)
      }
      const previous = durable ? undefined : this.receipts.get(key)
      if (previous) {
        if (previous.generation !== membershipGeneration) throw new CommandError('FORBIDDEN')
        if (previous.signature !== signature) throw new CommandError('IDEMPOTENCY_CONFLICT')
        if (action !== 'checklist.claim' || (previous.result as { state?: string }).state !== 'creating')
          return clone(previous.result as T)
      }
      const next = clone(this.data)
      const result = apply(next)
      if (durable) {
        const records = (next.receipts ??= {})
        for (const [id, r] of Object.entries(records)) if (r.expiresAt <= now) delete records[id]
        records[key] = {
          payloadDigest: signature,
          generation: membershipGeneration,
          expiresAt: now + 86400000,
          resultId:
            result && typeof result === 'object' && 'inviteId' in result ? String(result.inviteId) : undefined
        }
      }
      this.commit(next, familyId)
      if (!durable || result !== undefined)
        this.receipts.set(key, { signature, generation: membershipGeneration, result: clone(result) })
      return clone(result)
    }, true)
  }
}
