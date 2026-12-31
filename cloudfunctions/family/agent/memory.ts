import { forget, controls } from '@orange/family-agent'
import type { Handlers } from '@orange/contracts'
import { ensure, key, member, type Context, type Tx, type Home } from '../core/cloudbase'
import { find } from '../tasks/commands'
import { change } from './policy'
import { observationId, settings, valid, type Entry } from './repository'

export async function queueCleanup(tx: Tx, h: Home, now: number) {
  const id = key('agentCleanup', h.familyId, String(h.agentRevision))
  await tx.put(id, {
    id,
    kind: 'agentCleanup',
    familyId: h.familyId,
    state: 'pending',
    due: now,
    created: now,
    attempts: 0
  })
}
export function memory(ctx: Context): Partial<Handlers> {
  return {
    'memory.correct': (x) =>
      change(
        ctx,
        'memory.correct',
        x,
        async (tx, h) => {
          const id = observationId(h.familyId, x.taskId),
            e = await tx.get<Entry>(id),
            m = member(h, ctx.actorId)
          ensure(
            e?.type === 'observation' &&
              valid(h, e, ctx.now()) &&
              (m.role === 'owner' || m.caregiverId === e.value.caregiverId)
          )
          const row = await find(tx, h, x.taskId)
          row.task.version++
          delete row.learning
          await tx.put(x.taskId, row)
          await tx.remove(id)
        },
        false
      ),
    'settings.update': (x) =>
      change(ctx, 'settings.update', x, async (_, h) => {
        const c = settings(h)
        if (x.autoEnabled !== undefined) c.autoEnabled = x.autoEnabled
        if (x.learningPaused !== undefined && x.learningPaused !== c.learningPaused) {
          c.learningPaused = x.learningPaused
          c.learningVersion++
          c.barrier = (c.barrier ?? 0) + 1
        }
      }),
    'memory.forget': (x) =>
      change(ctx, 'memory.forget', x, async (tx, h) => {
        if (x.scope) ensure(h.roster.children.some((c) => c.childId === x.scope!.childId))
        const c = settings(h)
        const { next } = forget(
          { ...controls(h.familyId), ...c, revision: h.agentRevision, retired: [] },
          x.scope ? { kind: 'scope', scope: { ...x.scope, familyId: h.familyId } } : { kind: 'family' },
          ctx.now()
        )
        c.barrier = (c.barrier ?? 0) + 1
        if (!x.scope) delete h.trip
        c.epoch = next.epoch
        c.scopes = next.scopes
        c.autoEnabled = next.autoEnabled
        await queueCleanup(tx, h, ctx.now())
      })
  }
}
