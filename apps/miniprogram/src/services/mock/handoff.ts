import { gate } from './gate'
function activityEnded(db: Database, t: Task, r: Request) {
  const g = gate(db, t)
  return !!g && !r.activityGrants?.some((k) => g.grants.includes(k))
}
import { portrait } from '../portrait'
import {
  answer,
  matches,
  mine,
  offer,
  publicCard,
  validOffers,
  type Response
} from '../../../../../cloudfunctions/family/handoff/responses'
import { grant, winner, type Grant } from '../../../../../cloudfunctions/family/handoff/grants'
import { deny } from '../../../../../cloudfunctions/family/handoff/guards'
import { Runtime } from './runtime'
import { initialData, type Database } from './store'
import { defaultRoster } from './default-roster'
import {
  CommandError,
  requireVersion,
  type Handlers,
  type HelpAction,
  type HelpProgress,
  type Input,
  type Output,
  type Task,
  type TaskExtensions
} from '@orange/contracts'
import { clone, type Store } from './store'
import { newId } from '../write'
import { classify } from './agent'
import {
  changed,
  manages,
  allowed,
  member,
  original,
  unavailable
} from '../../../../../cloudfunctions/family/handoff/guards'
import { finish, reason } from '../../../../../cloudfunctions/family/handoff/transitions'
import { linked, setDone, temporary } from '../../../../../cloudfunctions/family/handoff/task-link'
import { digest, hex, lookup, refDigest, type Link } from '../../../../../cloudfunctions/family/handoff/links'
import {
  instruction,
  readChecked,
  type Instruction
} from '../../../../../cloudfunctions/family/handoff/instructions'
import {
  windowFor,
  summary,
  current,
  live,
  urgent,
  type Request
} from '../../../../../cloudfunctions/family/handoff/request'

export const identities = {
  mom: 'help-mom',
  dad: 'help-dad',
  gran: 'help-gran',
  admin: 'help-admin',
  u: 'mock-b',
  v: 'mock-b-member'
} as const
export const sceneNow = Date.parse('2026-12-30T15:30:00+08:00')
export function handoffScene(db: Database = initialData([])) {
  const familyId = 'D'
  const updatedAt = new Date(sceneNow).toISOString()
  const roster = (db.rosters.D = defaultRoster('D', 1))
  roster.children[0].childId = 'help-child'
  const members = (db.memberships ??= new Runtime().memberships)
  const base = { familyId, updatedAt, version: 1 }
  roster.caregivers.push({ ...base, label: '奶奶', caregiverId: 'D-gran' })
  for (const key of ['mom', 'dad', 'gran'] as const) {
    const p = roster.caregivers.find((c) => c.caregiverId === 'D-' + key)!
    p.memberRef = identities[key]
    members.find((m) => m.actorId === p.memberRef)!.caregiverId = p.caregiverId
  }
  db.tasks.push({
    ...base,
    taskId: 'ride',
    localItemId: 'ride',
    title: '接大宝放学',
    order: 0,
    childId: 'help-child',
    homeSchedule: { date: '2026-12-30', time: '16:30', precision: 'minute' },
    responsibleCaregiverId: 'D-gran',
    assignmentState: 'confirmed',
    assignmentVersion: 1,
    detailsVersion: 1,
    done: false,
    doneVersion: 0
  })
  db.reminders = [
    ...(db.reminders ?? []),
    {
      ...base,
      taskId: 'ride',
      assignmentVersion: 1,
      state: 'scheduled',
      reminderId: 'demo-ride',
      actorId: identities.gran,
      membershipGeneration: 1,
      fireAt: sceneNow + 1800000,
      taskAt: sceneNow + 3600000,
      templateKey: 'once',
      generation: 1
    }
  ]
  return db
}

type Receipt = { key: string; signature: string; requestId: string; expiresAt: number; generation?: number }
export interface HelpData {
  responses: Response[]
  grants: Grant[]
  requests: Request[]
  links: Link[]
  instructions: Instruction[]
  receipts: Receipt[]
}
function init(db: Database): HelpData {
  return (db.help ??= { responses: [], grants: [], requests: [], links: [], instructions: [], receipts: [] })
}
function self(db: Database, rt: Runtime, id: string) {
  const session = rt.session(id)
  const m = member(db.memberships!, id, session.actorId, session.membershipGeneration)
  const caregiverId = db.rosters[id].caregivers.find((p) => p.memberRef === m.actorId)?.caregiverId
  return { ...m, caregiverId }
}
function checkLink(db: Database, ref: string, now: number) {
  const h = init(db)
  const link = lookup(h.links, ref)
  const r = h.requests.find((r) => r.requestId === link.requestId)
  if (!r || now >= link.expiresAt || !live(r, now) || !linked(original(db.tasks, r), r)) return unavailable()
  return r
}
function authorized(db: Database, r: Request, actor: string, now: number) {
  const h = init(db)
  const t = original(db.tasks, r)
  const p = winner(db.memberships!, r, t, mine(h.responses, r, actor), h.grants, now) ?? unavailable()
  if (
    p.respondentRole === 'member' &&
    !db.rosters[r.familyId].caregivers.some(
      (c) => c.caregiverId === t.responsibleCaregiverId && c.memberRef === actor
    )
  )
    unavailable()
  return p
}
function card(db: Database, rt: Runtime, r: Request): Output<'help.open'> {
  const p = mine(init(db).responses, r, rt.actor)
  if (r.state === 'taken') {
    authorized(db, r, rt.actor, rt.now().getTime())
    return { ...summary(r), actions: ['detail'] }
  }
  return publicCard(r, p && matches(db.memberships!, r, p) ? p : undefined)
}
function reviewer(db: Database, rt: Runtime, r: Request) {
  const m = self(db, rt, r.familyId)
  if (!allowed(m, r, !!mine(init(db).responses, r, m.actorId))) deny()
  return m
}
function request(db: Database, x: { familyId: string; requestId: string }) {
  return init(db).requests.find((r) => r.familyId === x.familyId && r.requestId === x.requestId) ?? deny()
}
// 所有模拟客户端共用同一份原任务。读取前检查截止与身份，编辑、打卡在提交的同一快照内结束交接。
export function reconcile(db: Database, now: number) {
  const h = db.help
  const changed = new Set<string>()
  if (!h) return changed
  for (const r of h.requests) {
    if (r.state !== 'open' && r.state !== 'taken') continue
    const t = original(db.tasks, r)
    const why = activityEnded(db, t, r) ? 'changed' : reason(t, r, h, db.memberships!, now)
    if (!why) continue
    if (why === 'completed' && r.state === 'taken' && linked(t, r)) {
      const agent = db.agents?.[t.familyId]
      if (agent) {
        const event = {
          familyId: t.familyId,
          taskId: t.taskId,
          assignmentVersion: r.assignmentVersion,
          kind: 'completed' as const
        }
        const rows = agent.records.map((record) => ({
          record,
          taskId: record.taskId,
          familyId: t.familyId,
          assignmentVersion: t.assignmentVersion ?? 0
        }))
        agent.records = temporary(rows, event).map((row) => row.record)
      }
    }
    if (why === 'completed' || (why === 'changed' && r.detailsVersion !== (t.detailsVersion ?? 0))) {
      for (const reminder of db.reminders ?? [])
        if (
          reminder.familyId === t.familyId &&
          reminder.taskId === t.taskId &&
          (reminder.state === 'scheduled' || reminder.state === 'sending')
        )
          reminder.state = 'cancelled'
    }
    finish(h, t, r, why, now)
    changed.add(t.familyId)
  }
  return changed
}
export function settle(store: Store, rt: Runtime) {
  const { help, tasks, memberships } = store.data
  const now = rt.now().getTime()
  if (
    !help?.requests.some(
      (r) =>
        (r.state === 'open' || r.state === 'taken') &&
        (activityEnded(store.data, original(tasks, r), r) ||
          reason(original(tasks, r), r, help, memberships!, now))
    )
  )
    return
  const db = clone(store.data)
  const families = reconcile(db, now)
  if (!families.size) return
  const [first, ...others] = families
  for (const id of others) db.revisions[id] = (db.revisions[id] ?? 5) + 1
  store.commit(db, first)
}
export function progress(db: Database, rt: Runtime, t: Task): HelpProgress | undefined {
  if (!db.help) return
  const r = current(db.help.requests, t)
  if (!r) {
    const ended = db.help.requests
      .slice()
      .reverse()
      .find((r) => r.familyId === t.familyId && r.taskId === t.taskId && r.closeReason)
    if (!ended) return
    return {
      state: t.done ? 'done' : 'closed',
      version: ended.version,
      changed: ended.closeReason === 'changed',
      urgent: !t.done && ended.detailsVersion === (t.detailsVersion ?? 0) && urgent(ended, rt.now().getTime())
    }
  }
  const m = self(db, rt, t.familyId)
  const now = rt.now().getTime()
  const mineHere = mine(db.help.responses, r, m.actorId)
  const p = db.help.responses.find((a) => a.responseId === r.winnerResponseId)
  const offers = validOffers(db.memberships!, db.help.responses, r)
  return {
    state: r.state === 'open' && offers.valid.length ? 'waiting' : r.state,
    version: r.version,
    urgent: urgent(r, now),
    alias: r.state === 'taken' && p?.respondentRole === 'external' ? p.displayAlias : undefined,
    canQuit: r.state === 'taken' && p?.actorId === m.actorId,
    changed: offers.changed,
    canRevoke: manages(m, r),
    canReview: r.state === 'open' && allowed(m, r, !!mineHere),
    canResend: r.state === 'open' && m.actorId === r.creatorMemberId
  }
}
type Draft = {
  signature: string
  request: Request
  expires: number
  version: number
  previous?: string
  text: string
  ref: string
}
const receiptKey = (rt: Runtime, op: string) => digest([rt.actor, op])
export function handoffs(store: Store, rt: Runtime, extensions: TaskExtensions): Partial<Handlers> {
  const drafts = new Map<string, Draft>()
  const uncertain = new Map<string, string>()
  const now = () => rt.now().getTime()
  function write<K extends HelpAction>(
    action: K,
    x: Input<K> & { operationId: string },
    apply: (db: Database, h: HelpData, replay?: string) => [Request, Output<K>]
  ) {
    const external = 'ref' in x
    const membership = () =>
      rt.memberships
        .filter((m) => m.actorId === rt.actor)
        .map((m) => [m.familyId, m.membershipGeneration, m.state])
    const initial = action === 'help.respond' ? JSON.stringify(membership()) : undefined
    return rt
      .run(
        () => {
          if (initial && initial !== JSON.stringify(membership())) changed()
          const db = clone(store.data)
          const h = init(db)
          const key = receiptKey(rt, x.operationId)
          const signature = digest([action, x])
          const prev = h.receipts.find((i) => i.key === key)
          if (prev && !external && prev.generation !== rt.session().membershipGeneration) deny()
          if (prev && prev.signature !== signature) throw new CommandError('IDEMPOTENCY_CONFLICT')
          const [r, result] = apply(db, h, prev?.requestId)
          if (!prev) {
            const visibleChange =
              action === 'help.activate'
                ? h.links.length !== (store.data.help?.links.length ?? 0)
                : action !== 'help.respond' ||
                  JSON.stringify(h.responses) !== JSON.stringify(store.data.help?.responses)
            h.receipts.push({
              key,
              signature,
              generation: external ? undefined : rt.session().membershipGeneration,
              requestId: r.requestId,
              expiresAt: now() + 86400000
            })
            store.commit(db, r.familyId, visibleChange)
          }
          return clone(result)
        },
        true,
        external ? 'card' : 'family'
      )
      .catch((e) => {
        if (e instanceof CommandError && e.code === 'CHECK_STATUS' && action === 'help.revoke') {
          const key = receiptKey(rt, x.operationId)
          const h = init(store.data)
          const r = h.requests.find((r) => r.requestId === h.receipts.find((i) => i.key === key)?.requestId)
          if (r) uncertain.set(key, JSON.stringify([rt.actor, r.familyId, r.taskId]))
        }
        throw e
      })
  }
  function decide(x: Input<'help.confirm' | 'help.reject'>, confirm: boolean) {
    return write(confirm ? 'help.confirm' : 'help.reject', x, (db, h, replay) => {
      const r = request(db, x)
      reviewer(db, rt, r)
      const t = original(db.tasks, r)
      if (replay === r.requestId)
        return [r, { state: r.state === 'taken' ? 'taken' : r.state === 'open' ? 'open' : 'ended' }]
      if (r.state === 'taken') throw new CommandError('ALREADY_TAKEN')
      const p =
        h.responses.find((p) => p.requestId === r.requestId && p.responseId === x.responseId) ?? changed()
      if (
        !linked(t, r) ||
        t.done ||
        !live(r, now()) ||
        r.state !== 'open' ||
        r.version !== x.expectedVersion ||
        r.detailsVersion !== x.detailsVersion ||
        p.state !== 'offered' ||
        p.version !== x.responseVersion ||
        !matches(db.memberships!, r, p)
      )
        changed()
      if (!confirm) {
        p.state = 'rejected'
        p.version++
        return [r, { state: 'open' }]
      }
      if (!('verified' in x) || !x.verified || p.matchCode !== x.matchCode || rt.actor === p.actorId) deny()
      const person = db.rosters[r.familyId].caregivers.find((c) => c.memberRef === p.actorId)
      if (p.respondentRole === 'member' && !person) changed()
      p.state = 'accepted'
      p.version++
      r.winnerResponseId = p.responseId
      r.state = 'taken'
      r.version++
      if (p.respondentRole === 'external') h.grants.push(grant(r, p))
      for (const row of db.reminders ?? [])
        if (
          row.familyId === r.familyId &&
          row.taskId === r.taskId &&
          (row.state === 'scheduled' || row.state === 'sending')
        )
          row.state = 'cancelled'
      delete t.plannedCaregiverId
      t.responsibleCaregiverId = p.respondentRole === 'member' ? person!.caregiverId : undefined
      t.assignmentVersion = ++r.assignmentVersion
      t.assignmentState = 'confirmed'
      t.assignmentSource = 'handoff'
      t.temporary = true
      t.manualLock = true
      t.version++
      t.updatedAt = rt.now().toISOString()
      extensions.onChange(t, 'assignment')
      return [r, { state: 'taken' }]
    })
  }
  return {
    'help.prepare': async (x) => {
      const actor = rt.actor
      const generation = rt.session(x.familyId).membershipGeneration
      const bytes = await rt.randomBytes()
      return rt.run(() => {
        if (
          actor !== rt.actor ||
          rt.session(x.familyId).membershipGeneration !== generation ||
          bytes.length !== 24
        )
          throw new CommandError('FORBIDDEN')
        const db = store.data
        const m = self(db, rt, x.familyId)
        const t = original(db.tasks, x)
        requireVersion(t.version, x.expectedVersion)
        const h = db.help
        const prior = h && current(h.requests, t)
        if (prior?.state === 'taken') throw new CommandError('ALREADY_TAKEN')
        if (t.handoffId && (!prior || !live(prior, now()) || !linked(t, prior))) changed()
        if ([...uncertain.values()].includes(JSON.stringify([rt.actor, t.familyId, t.taskId])))
          throw new CommandError('CHECK_STATUS')
        const timing = windowFor(t, classify(t.title), now(), x.accessUntil ?? prior?.accessUntil)
        const text =
          prior && m.actorId === prior.creatorMemberId && !x.instruction
            ? readChecked(h!.instructions, prior, now(), rt.actor)
            : x.instruction
        if (prior && (timing.accessUntil !== prior.accessUntil || m.actorId !== prior.creatorMemberId))
          changed()
        const activityGrants = gate(db, t)?.grants
        if (activityGrants && !activityGrants.length) changed()
        const request: Request = {
          ...timing,
          activityGrants,
          taskId: t.taskId,
          familyId: t.familyId,
          creatorMemberId: m.actorId,
          creatorGeneration: m.membershipGeneration,
          requestId: newId(),
          priorCaregiverId: t.responsibleCaregiverId,
          detailsVersion: t.detailsVersion ?? 0,
          assignmentVersion: t.assignmentVersion ?? 0,
          state: 'open',
          version: 1
        }
        const key = receiptKey(rt, x.operationId)
        const signature = digest([x, generation])
        for (const [id, d] of drafts) if (d.expires <= now()) drafts.delete(id)
        const previous = drafts.get(key)
        if (previous && signature !== previous.signature) throw new CommandError('IDEMPOTENCY_CONFLICT')
        const draft = previous ?? {
          signature,
          request,
          ref: hex(bytes),
          version: t.version,
          previous: t.handoffId,
          expires: now() + 600000,
          text
        }
        drafts.set(key, draft)
        return {
          previewRef: draft.ref,
          summary: summary(draft.request),
          instruction: draft.text,
          version: t.version
        }
      })
    },
    'help.activate': (x) =>
      write('help.activate', x, (db, h, replay) => {
        const d = Array.from(drafts.values()).find((d) => d.ref === x.previewRef) ?? unavailable()
        const r = d.request
        const m = self(db, rt, r.familyId)
        if (
          m.actorId !== r.creatorMemberId ||
          m.membershipGeneration !== r.creatorGeneration ||
          x.expectedVersion !== d.version
        )
          changed()
        const t = original(db.tasks, r)
        if (activityEnded(db, t, r)) changed()
        const prior = current(h.requests, t)
        if (prior?.state === 'taken') throw new CommandError('ALREADY_TAKEN')
        if (replay) {
          if (prior?.requestId !== replay || !live(prior, now())) return changed()
          return [prior, { ref: d.ref }]
        }
        if (
          d.expires <= now() ||
          !live(r, now()) ||
          t.done ||
          (d.previous && d.previous !== t.handoffId) ||
          t.version !== d.version + (!d.previous && prior ? 1 : 0) ||
          r.detailsVersion !== (t.detailsVersion ?? 0) ||
          r.assignmentVersion !== (t.assignmentVersion ?? 0)
        )
          changed()
        if (prior) {
          if (
            !linked(t, prior) ||
            !live(prior, now()) ||
            r.accessUntil !== prior.accessUntil ||
            r.respondUntil !== prior.respondUntil ||
            !h.instructions.some((i) => i.requestId === prior.requestId && i.checkedText === d.text)
          )
            changed()
        } else {
          if (t.handoffId) changed()
          t.handoffId = r.requestId
          t.handoffVersion = (t.handoffVersion ?? 0) + 1
          t.version++
          t.updatedAt = rt.now().toISOString()
          h.requests.push(r)
          h.instructions.push(instruction(r, d.text))
        }
        const hash = refDigest(d.ref)
        const existing = h.links.find((l) => l.refDigest === hash)
        if (existing && existing.requestId !== (prior ?? r).requestId) changed()
        if (!existing)
          h.links.push({
            requestId: (prior ?? r).requestId,
            refDigest: hash,
            expiresAt: r.accessUntil,
            version: 1
          })
        return [prior ?? r, { ref: d.ref }]
      }),
    'help.open': (x) =>
      rt.run(
        () => {
          const r = checkLink(store.data, x.ref, now())
          return card(store.data, rt, r)
        },
        false,
        'card'
      ),
    'help.respond': (x) =>
      write('help.respond', x, (db, h, replay) => {
        const r = checkLink(db, x.ref, now())
        if (r.state !== 'open') return unavailable()
        if (!replay)
          answer(db.memberships!, h.responses, r, rt.actor, now(), x.displayAlias, x.willing, newId)
        return [r, card(db, rt, r)]
      }),
    'help.withdraw': (x) =>
      write('help.withdraw', x, (db, h, replay) => {
        const r = checkLink(db, x.ref, now())
        const p = mine(h.responses, r, rt.actor) ?? unavailable()
        if (r.state !== 'open' || p.responseId !== x.responseId || !matches(db.memberships!, r, p))
          unavailable()
        if (!replay) {
          if (p.state !== 'offered' || p.version !== x.expectedVersion) changed()
          p.state = 'withdrawn'
          p.version++
        }
        return [r, card(db, rt, r)]
      }),
    'help.review': (x) =>
      rt.run(() => {
        const db = store.data,
          r = request(db, x)
        reviewer(db, rt, r)
        if (!linked(original(db.tasks, x), r) || r.state !== 'open' || !live(r, now())) changed()
        const list = validOffers(db.memberships!, init(db).responses, r)
        return {
          version: r.version,
          detailsVersion: r.detailsVersion,
          changed: list.changed,
          offers: list.valid.map((p) => {
            const member =
              p.respondentRole === 'member'
                ? db.rosters[r.familyId].caregivers.find((c) => c.memberRef === p.actorId)
                : undefined
            return {
              ...offer(p),
              displayAlias: p.displayAlias,
              avatar: member ? portrait(member.label, false, member.avatar) : undefined
            }
          })
        }
      }),
    'help.reject': (x) => decide(x, false),
    'help.confirm': (x) => decide(x, true),
    'help.detail': (x) =>
      rt.run(
        () => {
          const db = store.data,
            r = checkLink(db, x.ref, now())
          const p = authorized(db, r, rt.actor, now())
          if (p.respondentRole === 'member')
            return { status: 'member', familyId: r.familyId, taskId: r.taskId }
          return {
            status: 'taken',
            instruction: readChecked(init(db).instructions, r, now(), rt.actor, p.actorId),
            accessUntil: summary(r).accessUntil,
            remainingMs: r.accessUntil - now(),
            version: r.version,
            grantVersion: init(db).grants.find((g) => g.requestId === r.requestId)!.version,
            actions: ['complete', 'quit']
          }
        },
        false,
        'card'
      ),
    'help.complete': (x) =>
      write('help.complete', x, (db, h) => {
        const r = checkLink(db, x.ref, now())
        const p = authorized(db, r, rt.actor, now())
        const g = h.grants.find(
          (g) => g.requestId === r.requestId && g.actorId === rt.actor && g.state === 'active'
        )
        if (p.respondentRole !== 'external' || !g || g.version !== x.expectedVersion) unavailable()
        const t = original(db.tasks, r)
        extensions.onChange(t, 'completed')
        Object.assign(t, setDone(t, true, t.doneVersion, rt.now().toISOString()))
        reconcile(db, now())
        return [r, { state: 'done' }]
      }),
    'help.quit': (x) =>
      write('help.quit', x, (db, h) => {
        const r = 'ref' in x ? checkLink(db, x.ref, now()) : request(db, x)
        const p = authorized(db, r, rt.actor, now())
        if (!('ref' in x)) {
          self(db, rt, x.familyId)
          if (p.respondentRole !== 'member' || x.taskId !== r.taskId) deny()
        }
        requireVersion(r.version, x.expectedVersion)
        finish(h, original(db.tasks, r), r, 'quit', now())
        return [r, { state: 'ended' }]
      }),
    'help.revoke': (x) =>
      write('help.revoke', x, (db, h, replay) => {
        const r = request(db, x),
          t = original(db.tasks, r)
        if (!manages(self(db, rt, r.familyId), r)) deny()
        if (!replay) {
          if (!linked(t, r) || !live(r, now())) changed()
          requireVersion(r.version, x.expectedVersion)
          finish(h, t, r, 'revoked', now())
        }
        return [r, { state: 'ended' }]
      }),
    'help.status': (x) =>
      rt.run(
        () => {
          const db = store.data,
            h = init(db)
          const key = x.operationId && receiptKey(rt, x.operationId)
          const receipt = key ? h.receipts.find((row) => row.key === key) : undefined
          if ('ref' in x) {
            const link = lookup(h.links, x.ref)
            const r = h.requests.find((r) => r.requestId === link.requestId) ?? unavailable()
            const p = mine(h.responses, r, rt.actor)
            const recorded = receipt?.requestId === r.requestId
            if (
              !live(r, now()) ||
              !p ||
              !matches(db.memberships!, r, p) ||
              (r.state === 'taken' && p.state !== 'accepted')
            )
              return {
                state: p?.state === 'accepted' && r.closeReason === 'changed' ? 'changed' : 'ended',
                recorded
              }
            return {
              state: r.state === 'taken' ? 'taken' : p.state === 'offered' ? 'offered' : 'open',
              recorded
            }
          }
          const caller = self(db, rt, x.familyId)
          if (receipt?.generation !== undefined && receipt.generation !== caller.membershipGeneration) deny()
          const t = original(db.tasks, x)
          const r = current(h.requests, t)
          if (receipt && uncertain.get(receipt.key) === JSON.stringify([rt.actor, t.familyId, t.taskId]))
            uncertain.delete(receipt.key)
          return {
            state: t.done ? 'done' : r?.state === 'closed' ? 'ended' : (r?.state ?? 'idle'),
            progress: progress(db, rt, t),
            recorded: h.requests.some(
              (a) => a.familyId === t.familyId && a.taskId === t.taskId && a.requestId === receipt?.requestId
            )
          }
        },
        false,
        'ref' in x ? 'card' : 'family'
      )
  }
}
