import type { ActivityMine, Input } from '@orange/contracts'
import type { Home, Tx } from '../core/cloudbase'
import {
  activeLink,
  check,
  getActivity,
  groupOf,
  response,
  version,
  type Env,
  type Link,
  type Target
} from './model'
import { projectActivity, type Activity, type Response } from './state'
import { digest } from '../handoff/links'
import { page } from './receipt'
export async function describe(e: Env, tx: Tx, a: Activity): Promise<ActivityMine> {
  const mine = await response(e, tx, a.activityId)
  return {
    ...(await version(e, tx, a)),
    detail: a.detail,
    host: a.ownerId === e.actorId,
    myResponse: projectActivity(a, mine, e.actorId, e.now()).myResponse
  }
}
export async function mine(e: Env, x: Input<'activity.mine'>) {
  const actorId = e.actorId
  const keys = new Map<string, Link | undefined>()
  if (x.section === 'personal') {
    for (const l of await e.db.query<Link>({ kind: 'activityLink', targetKind: 'personal', actorId }))
      keys.set(l.activityId, l)
  } else {
    if (x.section !== 'replied')
      for (const a of await e.db.query<Activity>({ kind: 'activity', ownerId: actorId }))
        keys.set(a.activityId, undefined)
    if (x.section !== 'hosted')
      for (const r of await e.db.query<Response>({ kind: 'response', actorId }))
        keys.set(r.activityId, undefined)
  }
  const list = page([...keys.keys()].sort(), digest([actorId, x.section, [...keys.keys()].sort()]), x.cursor)
  const rows: ActivityMine[] = []
  for (const activityId of list.rows)
    rows.push(
      await e.db.run(async (tx) => {
        const a = await getActivity(e, tx, { activityId })
        const v = await describe(e, tx, a)
        check(v.host || v.myResponse)
        const l = keys.get(activityId)
        if (l) {
          const t = await tx.get<Target>(l.targetKey)
          check(t?.targetId === actorId && t.targetKind === 'personal')
          v.adopted = t.adopted
          v.personalId = t.taskId
          v.joined = activeLink(l, await response(e, tx, activityId))
        }
        return v
      })
    )
  return { ...list, rows }
}
export async function summary(e: Env, x: Input<'activity.summary'>) {
  const { activityId } = x
  const a = await e.db.run((tx) => getActivity(e, tx, x))
  check(a.ownerId === e.actorId)
  const all = await e.db.query<Response>({ kind: 'response', activityId })
  const { counts } = a
  check(all.length === counts.pending + counts.declined + counts.confirmed, 'STALE_VERSION')
  const byActor = new Map(all.map((r) => [r.actorId, r]))
  const homes = new Map<string, Home>(),
    families = new Set<string>(),
    marked = new Set<string>()
  for (const l of await e.db.query<Link>({ kind: 'activityLink', targetKind: 'family', activityId })) {
    if (!l.active) continue
    const id = l.targetId
    if (!homes.has(id)) {
      const h = await e.db.run((tx) => tx.get<Home>(e.homeKey(id)))
      check(h, 'STALE_VERSION')
      homes.set(id, h)
    }
    if (activeLink(l, byActor.get(l.actorId), homes.get(id))) {
      marked.add(l.actorId)
      if (id !== a.organizerTarget) families.add(id)
    }
  }
  for (const [id, h] of homes)
    check(
      (await e.db.run((tx) => tx.get<Home>(e.homeKey(id))))?.viewRevision === h.viewRevision,
      'STALE_VERSION'
    )
  check((await e.db.run((tx) => getActivity(e, tx, x))).revision === a.revision, 'STALE_VERSION')
  const statsToken = digest([e.actorId, activityId, a.revision, [...marked].sort(), [...families].sort()])
  if (x.cursor) check(x.knownStatsToken === statsToken, 'STALE_VERSION')
  const rows = all
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((r) => ({
      ordinal: r.ordinal,
      alias: r.alias,
      adults: r.adults,
      children: r.children,
      group: groupOf(a, r),
      joinedFamily: marked.has(r.actorId)
    }))
    .filter((r) => !x.group || r.group === x.group)
  const { total, status } = projectActivity(a, undefined, e.actorId, e.now())
  return {
    ...page(rows, digest([statsToken, x.group]), x.cursor),
    total,
    status,
    statsRevision: a.revision,
    statsToken,
    counts,
    joinedFamilyCount: families.size
  }
}
