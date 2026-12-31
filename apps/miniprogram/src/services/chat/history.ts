import { reviewFields, safeParse, scheduleTime, type Session } from '@orange/contracts'
import { itemOf, type ChatCard } from './card'
import { sameScope } from './session'
import type { ActionStep } from './actions'

export const lifetime = 30 * 86400000
export type Recent = {
  schemaVersion: 1
  scope: Pick<Session, 'actorId' | 'familyId' | 'membershipGeneration'>
  conversationId: string
  cardId: string
  title: string
  kind: ChatCard['kind']
  date?: string
  updatedAt: number
  expiresAt: number
  bindings: ChatCard['bindings']
  draft?: ChatCard
  draftRef?: string
  steps: ActionStep[]
}
function snapshot({ actorId, familyId, membershipGeneration }: Session, c: ChatCard, now: number): Recent {
  const { sourceId, revision, copyId, copyVersion, taskId, taskVersion, activityId, requestId } = c.bindings
  const bindings = { sourceId, revision, copyId, copyVersion, taskId, taskVersion, activityId, requestId }
  const { cardId, conversationId, kind, editRev, typeOrigin } = c
  const title = c.title.slice(0, 80)
  const steps = (c.steps ?? []).map(({ step, operationId, targetRef, baseVersion, status, resultRef }) => ({
    cardId,
    step,
    operationId,
    targetRef,
    baseVersion,
    status,
    resultRef
  }))
  const base: Recent = {
    schemaVersion: 1,
    scope: { actorId, familyId, membershipGeneration },
    cardId,
    conversationId,
    kind,
    title,
    updatedAt: now,
    expiresAt: now + lifetime,
    date: c.rows.find((r) => r.date)?.date,
    bindings,
    draftRef: c.draftRef,
    steps
  }
  if ((copyId || taskId) && !c.pendingSave) return base
  const prep = safeParse(reviewFields.preparation, c.preparation)
  const rows = c.rows.map((row) => ({
    ...itemOf(row),
    origin: row.origin,
    manualFields: row.manualFields,
    fieldRev: Object.fromEntries(row.manualFields.map((k) => [k, row.fieldRev[k]]))
  }))
  const plans: ChatCard['plans'] = {}
  for (const r of rows) {
    const plan = c.plans[r.itemId]
    if (!plan) continue
    const time = safeParse(scheduleTime, plan.homeSchedule)
    plans[r.itemId] = { childId: plan.childId, homeSchedule: time.success ? time.output : undefined }
  }
  base.draft = {
    cardId,
    conversationId,
    kind,
    title,
    editRev,
    typeOrigin,
    rows,
    plans,
    tombstones: c.tombstones,
    issues: [],
    hints: [],
    bindings,
    preparation: prep.success ? prep.output : undefined,
    originalCardId: c.originalCardId
  }
  return base
}

export class History {
  private versions = new Map<string, number>()
  private high = 0
  constructor(
    private storage: { read: () => string; write: (value: string) => void },
    private time: () => number
  ) {}
  token(id: string) {
    return this.versions.get(id) ?? 0
  }
  private invalidate(id: string) {
    this.versions.set(id, this.token(id) + 1)
  }
  private read(session?: Session) {
    const now = this.time()
    if (!Number.isSafeInteger(now) || now <= 0 || now < this.high) throw Error('clock')
    this.high = now
    const all: Recent[] = JSON.parse(this.storage.read() || '[]')
    const rows = all.filter((r) => {
      if (r.schemaVersion !== 1 || !r.scope) return false
      const wrong =
        session &&
        session.actorId === r.scope.actorId &&
        (!session.familyIds.includes(r.scope.familyId) ||
          (r.scope.familyId === session.familyId &&
            r.scope.membershipGeneration !== session.membershipGeneration))
      if (wrong || r.expiresAt <= now || r.expiresAt !== r.updatedAt + lifetime) {
        this.invalidate(r.cardId)
        return false
      }
      return true
    })
    if (rows.length !== all.length) this.storage.write(JSON.stringify(rows))
    return rows
  }
  sweep(session?: Session) {
    try {
      this.read(session)
      return true
    } catch {
      return false
    }
  }
  list(session: Session) {
    try {
      return this.read(session)
        .filter((r) => sameScope(session, r.scope) && r.updatedAt <= this.high)
        .sort((a, b) => b.updatedAt - a.updatedAt)
    } catch {
      return []
    }
  }
  put(session: Session, c: ChatCard, token: number) {
    try {
      const rows = this.read(session)
      if (this.token(c.cardId) !== token) return false
      const next = rows.filter((r) => r.cardId !== c.cardId || !sameScope(session, r.scope))
      next.push(snapshot(session, c, this.high))
      this.storage.write(JSON.stringify(next))
      return true
    } catch {
      return false
    }
  }
  remove(session: Session, id: string) {
    try {
      const rows = this.read(session).filter((r) => r.cardId !== id || !sameScope(session, r.scope))
      this.storage.write(JSON.stringify(rows))
      this.invalidate(id)
      return true
    } catch {
      return false
    }
  }
}
