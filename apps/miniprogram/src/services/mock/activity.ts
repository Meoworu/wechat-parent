import { CommandError, type Handlers } from '@orange/contracts'
import { handlers } from '../../../../../cloudfunctions/family/activity/commands'
import type { Env } from '../../../../../cloudfunctions/family/activity/model'
import type { Home, Tx } from '../../../../../cloudfunctions/family/core/cloudbase'
import { digest } from '../../../../../cloudfunctions/family/handoff/links'
import { clone, type Store, type Database } from './store'
import type { Runtime } from './runtime'
import { newId } from '../write'
import { reconcile } from './handoff'
const queues = new WeakMap<Store, Promise<unknown>>()
import { mockKey } from './gate'
export function mockEnv(store: Store, rt: Runtime): Env {
  const drafts = new WeakMap<Tx, Database>()
  const homeKey = (f: string) => 'home:' + f
  function home(data: Database, familyId: string): Home {
    return {
      familyId,
      members: data.memberships!.filter((m) => m.familyId === familyId),
      roster: data.rosters[familyId],
      profile: data.profiles?.[familyId],
      order: data.tasks.length,
      viewRevision: data.revisions[familyId] ?? 5,
      agentRevision: 0
    }
  }
  const e: Env = {
    get actorId() {
      return rt.actor
    },
    now: () => rt.now().getTime(),
    enabled: true,
    key: mockKey,
    homeKey,
    random: newId,
    retry: () => false,
    reference: async (_, actor, type, id) => digest([actor, type, id]).slice(0, 48),
    access: async (tx, f) => {
      rt.session(f)
      return home(drafts.get(tx)!, f)
    },
    find: async (tx, h, id) => {
      const data = drafts.get(tx)!
      const task = data.tasks.find((t) => t.familyId === h.familyId && t.taskId === id && !t.stopped)
      if (!task || data.copies.some((c) => c.copyId === task.copyId && c.state === 'creating'))
        throw new CommandError('FORBIDDEN')
      return { kind: 'task', task: clone(task), activityId: data.activityTasks?.[id], familyId: h.familyId }
    },
    async save(tx, h, row, now, important, create) {
      const db = drafts.get(tx)!,
        id = row.task.taskId,
        f = h.familyId
      if (create) db.tasks.push(row.task)
      else db.tasks[db.tasks.findIndex((t) => t.taskId === id && t.familyId === f)] = row.task
      ;(db.activityTasks ??= {})[id] = row.activityId!
      if (important) {
        for (const r of db.reminders ?? [])
          if (r.taskId === id && ['scheduled', 'sending'].includes(r.state)) r.state = 'cancelled'
        if (row.task.handoffId) row.task.detailsVersion = (row.task.detailsVersion ?? 0) + 1
        reconcile(db, now)
      }
      db.revisions[f] = (db.revisions[f] ?? 5) + 1
    },
    db: {
      async query<T>(filter: Record<string, string>) {
        return clone(
          Object.values(store.data.activities ?? {}).filter((r) =>
            Object.entries(filter).every(([k, v]) => (r as Record<string, unknown>)[k] === v)
          )
        ) as T[]
      },
      async run<T>(work: (tx: Tx) => Promise<T>) {
        const actor = rt.actor
        const run = async () => {
          const before = store.data,
            data = clone(before),
            rows = (data.activities ??= {})
          let dirty = false
          const tx: Tx = {
            async get<T>(id: string) {
              return clone(id.startsWith('home:') ? home(data, id.slice(5)) : rows[id]) as T | undefined
            },
            async insert(id, value) {
              if (rows[id]) throw new CommandError('STALE_VERSION')
              await tx.put(id, value)
            },
            async put(id, value) {
              rows[id] = clone(value)
              dirty = true
            },
            async remove(id) {
              delete rows[id]
              dirty = true
            },
            async incrementRevision() {
              throw new CommandError('UNAVAILABLE')
            }
          }
          drafts.set(tx, data)
          const value = await work(tx)
          if (actor !== rt.actor) throw new CommandError('FORBIDDEN')
          if (dirty) {
            if (before !== store.data) throw new CommandError('STALE_VERSION')
            store.commit(data, '', false)
          }
          return clone(value)
        }
        const next = (queues.get(store) ?? Promise.resolve()).then(run, run)
        queues.set(
          store,
          next.then(
            () => {},
            () => {}
          )
        )
        return next
      }
    }
  }
  return e
}
export function mockActivities(store: Store, rt: Runtime): Partial<Handlers> {
  return Object.fromEntries(
    Object.entries(handlers(mockEnv(store, rt))).map(([action, fn]) => [
      action,
      (x: object) =>
        rt.run(
          () => (fn as (v: object) => Promise<unknown>)(x),
          'operationId' in x,
          'familyId' in x ? 'family' : 'card'
        )
    ])
  )
}
