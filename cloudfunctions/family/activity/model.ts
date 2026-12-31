import {
  CommandError,
  isPrivate,
  selectFamily,
  taskVersions,
  type ActivityVersion,
  type ErrorCode,
  type PublicFields,
  type Task
} from '@orange/contracts'
import type { Tx, Database, Home } from '../core/cloudbase'
import type { Row } from '../tasks/commands'
import { digest } from '../handoff/links'
import { meeting, projectActivity, type Activity, type Response } from './state'
export interface Env {
  actorId: string
  now: () => number
  db: Database
  key: (type: string, ...ids: string[]) => string
  random: () => string
  access: (tx: Tx, family: string) => Promise<Home>
  homeKey: (family: string) => string
  find: (tx: Tx, h: Home, id: string) => Promise<Row>
  reference: (tx: Tx, actor: string, type: string, id: string) => Promise<string>
  save: (tx: Tx, h: Home, row: Row, now: number, important: boolean, create?: boolean) => Promise<void>
  retry: (e: unknown) => boolean
  enabled: boolean
}
export function check(condition: unknown, code: ErrorCode = 'FORBIDDEN'): asserts condition {
  if (!condition) throw new CommandError(code)
}
export type Link = {
  id?: string
  state?: 'pending' | 'inactive'
  due?: number
  kind: 'activityLink'
  activityId: string
  targetKey: string
  targetId: string
  actorId: string
  targetKind: 'personal' | 'family'
  generation?: number
  epoch: number
  version: number
  active: boolean
}
export type Target = {
  kind: 'activityTarget'
  activityId: string
  targetId: string
  targetKind: 'family' | 'personal'
  taskId: string
  adopted: PublicFields
  revision: number
  version: number
  organizer?: boolean
}
export const changeKey = (task: Task) => digest(taskVersions([task]))
export function safe(d: PublicFields, now: number, h?: Home) {
  const names = h
    ? [
        h.profile?.name ?? '',
        ...h.roster.children.map((c) => c.nickname),
        ...h.roster.caregivers.flatMap((c) => [c.displayName ?? '', c.label])
      ]
    : []
  check(
    meeting(d) > now &&
      ![d.title, d.place, d.description ?? ''].some((v) => isPrivate(v, names)) &&
      !isPrivate(d.hostAlias, []),
    'REVIEW_REQUIRED'
  )
}
export async function version(e: Env, tx: Tx, a: Activity): Promise<ActivityVersion> {
  return {
    activityId: a.activityId,
    version: a.version,
    arrangementRevision: a.arrangementRevision,
    status: projectActivity(a, undefined, e.actorId, e.now()).status,
    ref: await e.reference(tx, a.ownerId, 'activity', a.activityId)
  }
}
export async function lock(e: Env, tx: Tx, familyId: string) {
  await tx.lockHome?.(e.homeKey(familyId))
  return e.access(tx, familyId)
}
export async function getActivity(
  e: Env,
  tx: Tx,
  x: { activityId: string } | { ref: string },
  write = false
) {
  const id =
    'ref' in x
      ? (await tx.get<{ activityId: string }>(e.key('actRef', digest(x.ref))))?.activityId
      : x.activityId
  check(id, 'LINK_UNAVAILABLE')
  const k = e.key('act', id)
  if (write) await tx.lockActivity?.(k)
  const a = await tx.get<Activity>(k)
  check(a?.kind === 'activity' && a.activityId === id, 'LINK_UNAVAILABLE')
  return a
}
export const response = (e: Env, tx: Tx, id: string, actor = e.actorId) =>
  tx.get<Response>(e.key('response', id, actor))
export const groupOf = (a: Activity, r: Response) =>
  r.choice === 'no'
    ? ('declined' as const)
    : r.arrangementRevision === a.arrangementRevision
      ? ('confirmed' as const)
      : ('pending' as const)
export const memberGeneration = (h: Home, actor: string) =>
  selectFamily(actor, h.familyId, h.members).membershipGeneration
export const activeLink = (l: Link | undefined, r: Response | undefined, h?: Home) =>
  !!l?.active &&
  l.epoch === r?.generation &&
  r.choice === 'yes' &&
  (l.targetKind === 'personal' ||
    !!h?.members.some(
      (m) => m.actorId === l.actorId && m.state === 'active' && m.membershipGeneration === l.generation
    ))
export const targetKey = (e: Pick<Env, 'key'>, id: string, kind: string, target: string) =>
  e.key('activityTarget', id, kind, target)
export const linkKey = (e: Pick<Env, 'key'>, target: string, actor: string) =>
  e.key('activityLink', target, actor)
export async function transact<T>(e: Env, work: (tx: Tx) => Promise<T>): Promise<T> {
  for (let n = 0; ; n++)
    try {
      return await e.db.run(work)
    } catch (err) {
      if (n >= 2 || !e.retry(err)) throw err
    }
}
export async function receipt(
  e: Env,
  tx: Tx,
  action: string,
  x: { operationId: string },
  generation?: number,
  scope: { activityId?: string; targetKey?: string; taskId?: string; committedVersion: number } = {
    committedVersion: 1
  }
) {
  const id = e.key('actReceipt', e.actorId, x.operationId),
    now = e.now()
  const prior = await tx.get<{ due: number; signature: string; resultKey: string; generation?: number }>(id)
  const signature = digest([action, x])
  if (prior && prior.due > now) {
    check(prior.generation === generation)
    check(prior.signature === signature, 'IDEMPOTENCY_CONFLICT')
    return prior.resultKey
  }
  const row = {
    id,
    kind: 'actReceipt',
    state: 'pending',
    actorId: e.actorId,
    operationId: x.operationId,
    action,
    payloadDigest: signature,
    signature,
    generation,
    ...scope,
    due: now + 86400000,
    resultKey: e.random()
  }
  if (!prior) await tx.insert(id, row)
  else await tx.put(id, row)
  return undefined
}
