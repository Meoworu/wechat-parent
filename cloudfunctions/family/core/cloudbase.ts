import { resolveCard } from '../sources/resolve'
import { agent } from '../agent/register'
import { snapshot, type Snapshot, type Settings } from '../agent/repository'
import { reminders } from '../reminders/commands'
import { sources } from '../sources/commands'
import { copies } from '../copies/materialize'
import { randomBytes } from 'node:crypto'
import {
  commandBus,
  CommandError,
  agentInputs,
  preparationInputs,
  reminderInputs,
  inviteInputs,
  rosterInputs,
  cardInputs,
  listInputs,
  inputs,
  safeParse,
  selectFamily,
  manual,
  type Bus,
  type Commands,
  type Handlers,
  type Membership,
  type Roster,
  type Session,
  type TaskExtensions,
  type Write
} from '@orange/contracts'
import { digest } from '../agent/receipts'
import { taskCommands } from '../tasks/commands'
import { publicCommands } from '../copies/claim'
import { rosters } from '../roster/commands'
import { helpInputs } from '@orange/contracts'
import { help } from '../handoff/register'
import { activityCommands } from '../activity/read'
import { invitationInputs } from '@orange/contracts'
import { invitations } from '../invites/commands'

export const environment = 'payable-kingfisher-d3c47f7499227'
export const appId = 'wx48d26c4c06bdfdbe'
export const collection = 'orange_schedule'
export const randomId = () => randomBytes(18).toString('hex')
export const key = (type: string, ...parts: string[]) => digest([type, ...parts]).slice(0, 32)
export function ensure(value: unknown, code: CommandError['code'] = 'FORBIDDEN'): asserts value {
  if (!value) throw new CommandError(code)
}
export function identity(context: { APPID?: string; OPENID?: string; ENV?: string }) {
  ensure(
    context.APPID === appId &&
      typeof context.OPENID === 'string' &&
      context.OPENID.trim() &&
      (!context.ENV || context.ENV === environment)
  )
  return { actorId: key('account', appId, context.OPENID), openId: context.OPENID }
}
// set 是覆盖写。并发首次写入必须靠数据库的 _id 唯一约束裁决。
export class DuplicateKey extends Error {}
export interface Tx {
  candidates?: Snapshot
  lockAccount?(id: string): Promise<void>
  lockUsage?(id: string): Promise<void>
  lockActivity?(id: string): Promise<void>
  lockHome?(id: string): Promise<void>
  incrementRevision(id: string): Promise<void>
  insert(id: string, value: object): Promise<void>
  get<T>(id: string): Promise<T | undefined>
  put(id: string, value: object): Promise<void>
  remove(id: string): Promise<void>
}
export interface Database {
  run<T>(work: (tx: Tx) => Promise<T>): Promise<T>
  query<T>(filter: Record<string, string>, before?: number): Promise<T[]>
}
export type Account = {
  actorId: string
  openId: string
  familyIds: string[]
  familyId: string
  revision?: number
  secret: string
}
export type Home = {
  trip?: import('@orange/contracts').Trip
  hasActivities?: boolean
  profile?: import('@orange/contracts').FamilyProfile
  childrenVersion?: number
  identityPrompt?: 'new' | 'skipped'
  handoffs?: string[]
  offers?: string[]
  agent?: Settings
  generalInvites?: import('../invites/state').Index[]
  pending?: import('@orange/contracts').Invitation[]
  creating?: string[]
  familyId: string
  viewRevision: number
  agentRevision: number
  order: number
  members: Membership[]
  roster: Roster
}
type Receipt = {
  command: string
  payloadDigest: string
  generation: number
  targetId: string
  resultId: string
  expiresAt: number
}
export const homeKey = (id: string) => key('family', id)
export type FamilyExtensions = TaskExtensions & {
  weather?: import('../agent/tencent-weather').WeatherTool
  // 扩展与成员写入共用事务，只能在 tx 内写入，禁止网络调用或提交外部副作用。
  onMembership?: (tx: Tx, member: Readonly<Membership>) => Promise<void>
}
export type Context = {
  db: Database
  actorId: string
  now: () => number
  extensions: FamilyExtensions
  session: (tx: Tx) => Promise<Session>
  access: (tx: Tx, familyId: string) => Promise<Home>
  write: <T>(
    action: string,
    input: Write,
    work: (
      tx: Tx,
      h: Home,
      previous?: Receipt
    ) => Promise<{ value: T; id: string; changed?: boolean; agent?: boolean }>
  ) => Promise<T>
}
export function bump(tx: Tx, h: Home, agent = true) {
  h.viewRevision++
  if (agent) h.agentRevision++
  return tx.put(homeKey(h.familyId), h)
}
export function member(h: Home, actorId: string) {
  return selectFamily(actorId, h.familyId, h.members)
}
export function receiptKey(actor: string, x: Write) {
  return key('receipt', actor, x.familyId, x.operationId)
}
function initial(actorId: string, familyId: string, updatedAt: string): Home {
  const base = { familyId, version: 1, updatedAt }
  return {
    familyId,
    identityPrompt: 'new',
    viewRevision: 1,
    agentRevision: 1,
    order: 0,
    members: [{ ...base, actorId, role: 'owner', state: 'active', membershipGeneration: 1 }],
    roster: {
      children: [],
      caregivers: ['爸爸', '妈妈'].map((label) => ({ ...base, label, caregiverId: randomId() }))
    }
  }
}
function view(a: Account, h: Home): Session {
  const { role, membershipGeneration } = member(h, a.actorId)
  return {
    actorId: a.actorId,
    familyId: h.familyId,
    familyIds: a.familyIds,
    role,
    membershipGeneration,
    timezone: 'Asia/Shanghai'
  }
}
export function service(
  db: Database,
  user: ReturnType<typeof identity>,
  now = Date.now,
  extensions: FamilyExtensions = manual,
  scope?: { actorId: string; familyId: string; membershipGeneration: number },
  template?: string
): Bus {
  const { actorId } = user
  const session = async (tx: Tx) => {
    let a = await tx.get<Account>(actorId)
    if (!a) {
      const familyId = randomId(),
        h = initial(actorId, familyId, new Date(now()).toISOString())
      a = { ...user, familyId, familyIds: [familyId], secret: randomId() }
      await tx.insert(actorId, a)
      await tx.put(homeKey(familyId), h)
      return view(a, h)
    }
    const h = await tx.get<Home>(homeKey(a.familyId))
    ensure(h)
    return view(a, h)
  }
  const access = async (tx: Tx, familyId: string) => {
    const a = await tx.get<Account>(actorId)
    ensure(a?.actorId === actorId && a.familyId === familyId && a.familyIds.includes(familyId))
    const h = await tx.get<Home>(homeKey(familyId))
    ensure(h?.familyId === familyId)
    const m = member(h, actorId)
    if (scope)
      ensure(
        scope.actorId === actorId &&
          scope.familyId === familyId &&
          scope.membershipGeneration === m.membershipGeneration
      )
    return h
  }
  const ctx: Context = {
    db,
    now,
    extensions,
    actorId,
    session,
    access,
    write: async (action, input, work) => {
      const execute = async () => {
        const auto = ['task.create', 'checklist.claim', 'preparation.apply'].includes(action)
        const data = auto
          ? await snapshot(ctx, input.familyId).catch((error) => {
              if (error instanceof CommandError && error.code === 'FORBIDDEN') throw error
              return undefined
            })
          : undefined
        return db.run(async (tx) => {
          if ('taskId' in input && typeof input.taskId === 'string') {
            const peek = await tx.get<{ familyId: string; activityId?: string }>(input.taskId)
            if (peek?.activityId && peek.familyId === input.familyId)
              await tx.lockActivity?.(key('act', peek.activityId))
          }
          if (tx.lockHome) {
            await access(tx, input.familyId)
            await tx.lockHome(homeKey(input.familyId))
          }
          const h = await access(tx, input.familyId),
            generation = member(h, actorId).membershipGeneration
          if ('membershipGeneration' in input) ensure(input.membershipGeneration === generation)
          const rid = receiptKey(actorId, input),
            payloadDigest = digest([action, input])
          const receipt = await tx.get<Receipt>(rid)
          const prior = receipt && receipt.expiresAt > now() ? receipt : undefined
          if (prior) {
            ensure(prior.generation === generation)
            ensure(prior.payloadDigest === payloadDigest, 'IDEMPOTENCY_CONFLICT')
          }
          if (data) {
            if (data.revision !== h.agentRevision) throw new DuplicateKey()
            tx.candidates = { ...data, busy: [...data.busy] }
          }
          const result = await work(tx, h, prior)
          if (result.changed) await bump(tx, h, result.agent)
          if (!prior) {
            const due = now() + 86400000
            const value = {
              id: rid,
              kind: 'receipt',
              state: 'pending',
              due,
              command: action,
              generation,
              payloadDigest,
              targetId: 'localItemId' in input ? input.localItemId : result.id,
              resultId: result.id,
              expiresAt: due
            }
            if (!receipt && (action === 'source.save' || action === 'checklist.claim'))
              await tx.insert(rid, value)
            else await tx.put(rid, value)
          }
          return result.value
        })
      }
      for (let retry = 0; ; retry++) {
        try {
          return await execute()
        } catch (error) {
          if (!(error instanceof DuplicateKey)) throw error
          ensure(retry < 2, 'STALE_VERSION')
        }
      }
    }
  }
  const handlers: Partial<Handlers> = {
    'chat.clock': async () => now(),
    'session.open': async () => {
      try {
        return await db.run(session)
      } catch (e) {
        if (!(e instanceof DuplicateKey)) throw e
        return db.run(session)
      }
    },
    'family.select': (x) =>
      db.run(async (tx) => {
        const candidate = await tx.get<Account>(actorId)
        ensure(candidate?.familyIds.includes(x.familyId))
        await tx.lockHome?.(homeKey(x.familyId))
        await tx.lockAccount?.(actorId)
        const a = await tx.get<Account>(actorId),
          h = await tx.get<Home>(homeKey(x.familyId))
        ensure(a && h && a.familyIds.includes(h.familyId))
        const result = view(a, h),
          id = key('select', actorId, x.operationId)
        const old = await tx.get<{ familyId: string; generation?: number }>(id)
        if (old) {
          ensure(old.familyId === h.familyId, 'IDEMPOTENCY_CONFLICT')
          ensure(old.generation === undefined || old.generation === result.membershipGeneration)
          ensure(a.familyId === h.familyId, 'STALE_VERSION')
          return result
        }
        await tx.put(actorId, { ...a, familyId: h.familyId })
        await tx.put(id, { familyId: h.familyId, generation: result.membershipGeneration })
        return result
      }),
    'sharing.capabilities': async () => ({
      activity: process.env.ORANGE_ACTIVITY !== 'off',
      list: process.env.ORANGE_PUBLICATION !== 'off',
      help: process.env.ORANGE_HELP !== 'off'
    }),
    ...help(ctx),
    ...activityCommands(ctx),
    ...taskCommands(ctx),
    ...agent(ctx),
    ...sources(ctx),
    'card.resolve': resolveCard(ctx),
    ...copies(ctx),
    ...publicCommands(ctx),
    ...rosters(ctx),
    ...invitations(ctx),
    ...reminders(ctx, template)
  }
  const router = commandBus(handlers)
  const schemas = {
    ...helpInputs,
    ...invitationInputs,
    ...inputs,
    ...agentInputs,
    ...preparationInputs,
    ...cardInputs,
    ...listInputs,
    ...rosterInputs,
    ...inviteInputs,
    ...reminderInputs
  }
  return {
    async call(action, input) {
      ensure(Object.hasOwn(handlers, action) && Object.hasOwn(schemas, action), 'UNAVAILABLE')
      const result = safeParse(schemas[action as keyof typeof schemas], input)
      ensure(result.success, 'INVALID_INPUT')
      return router.call(action, result.output as typeof input)
    }
  }
}
