import type { ActivityTask } from '@orange/contracts'
import type { Home, Tx } from '../core/cloudbase'
import { digest } from '../handoff/links'
import { activeLink, check, groupOf, linkKey, targetKey, type Env, type Link, type Target } from './model'
import { meeting, type Activity, type Response } from './state'
type Pair = { l?: Link; r?: Response }
export function eligibility(a: Activity, t: Target, rows: Pair[], actor: string, h?: Home) {
  const valid = rows.filter(({ l, r }) => activeLink(l, r, h))
  const state: ActivityTask['state'] = a.cancelledAt
    ? 'cancelled'
    : !t.organizer && !valid.length
      ? 'left'
      : a.arrangementRevision !== t.revision
        ? 'outdated'
        : 'current'
  const l = valid.find(({ l, r }) => l!.actorId === actor && groupOf(a, r!) === 'confirmed')?.l
  const token =
    state === 'current' && l
      ? digest([a.activityId, t.revision, l.targetKey, l.version, l.epoch, l.generation])
      : undefined
  const { date, time, place, title, description } = state === 'outdated' ? a.detail : t.adopted
  const view: ActivityTask = { state, date, time, place, title, description, canRemind: !!token }
  const grants =
    state !== 'current'
      ? []
      : t.organizer
        ? [digest([a.activityId, t.revision])]
        : valid.map(({ l }) =>
            digest([a.activityId, t.revision, l!.actorId, l!.generation, l!.version, l!.epoch])
          )
  return { view, token, grants }
}
type Keys = Pick<Env, 'key'>
export async function inspect(e: Keys, tx: Tx, id: string, taskId: string, actor: string, h?: Home) {
  const k = targetKey(e, id, h ? 'family' : 'personal', h?.familyId ?? actor)
  const t = await tx.get<Target>(k),
    a = await tx.get<Activity>(e.key('act', id))
  check(t?.taskId === taskId && t.activityId === id && a?.activityId === id)
  const rows: Pair[] = []
  for (const m of h ? h.members.filter((m) => m.state === 'active') : [{ actorId: actor }]) {
    const l = await tx.get<Link>(linkKey(e, k, m.actorId))
    if (l?.active) rows.push({ l, r: await tx.get<Response>(e.key('response', id, m.actorId)) })
  }
  return { ...eligibility(a, t, rows, actor, h), version: t.revision, taskAt: meeting(t.adopted) }
}
