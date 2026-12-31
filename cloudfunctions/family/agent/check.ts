import { requireVersion, suggestionCheck, type Handlers, type FollowResult } from '@orange/contracts'
import { load } from './changes'
import { describe, type FollowUp } from './windows'
import { planTravel, taskNotice } from './travel'
import { digest } from '../handoff/links'
import { ensure, member, homeKey, randomId, type Context, type Tx } from '../core/cloudbase'
import type { Copy } from '../copies/materialize'
export function checks(ctx: Context): Partial<Handlers> {
  const { actorId, db, now, access } = ctx
  async function lock(tx: Tx, familyId: string) {
    await access(tx, familyId)
    await tx.lockHome?.(homeKey(familyId))
    return access(tx, familyId)
  }
  return {
    'preparation.check': async (x) => {
      const { familyId, copyId } = x
      const start = await db.run(async (tx) => {
        const h = await lock(tx, familyId)
        const old = await tx.get<Copy>(copyId)
        if (old?.familyId === familyId && old.copyId === copyId && old.cancelled)
          return {
            result: {
              state: 'cancelled',
              revision: old.version,
              targets: [],
              pending: [],
              gaps: []
            } satisfies FollowResult
          }
        const { copy, tasks, lines } = await load(tx, h, copyId)
        const { t, trip, p, id, project } = describe(copy, tasks, lines, now())
        if (!t || !p || process.env.ORANGE_FOLLOWUP === 'off' || process.env.ORANGE_PREPARATION === 'off')
          return { result: project() }
        const saved = await tx.get<FollowUp>(id)
        if (
          saved &&
          (saved.status === 'done' ||
            (saved.status === 'running' && saved.until > now()) ||
            (saved.status === 'failed' && !x.retry))
        )
          return { result: project(saved) }
        const lease = randomId()
        await tx.put(id, {
          id,
          kind: 'followUp',
          state: 'pending',
          ...p,
          copyId,
          familyId,
          revision: copy.version,
          status: 'running',
          lease,
          until: now() + 30000,
          pending: []
        } satisfies FollowUp)
        return {
          t,
          trip: trip ?? {},
          id,
          lease,
          view: h.viewRevision,
          revision: h.agentRevision,
          generation: member(h, actorId).membershipGeneration
        }
      })
      if (start.result) return start.result
      const { t, id, lease, trip } = start
      const r = await planTravel(
        ctx,
        familyId,
        taskNotice(t),
        trip,
        start.revision,
        t.childId,
        t.responsibleCaregiverId ?? t.plannedCaregiverId,
        t.taskId
      ).catch(() => undefined)
      return db.run(async (tx) => {
        const h = await lock(tx, familyId)
        ensure(member(h, actorId).membershipGeneration === start.generation)
        const row = await tx.get<FollowUp>(id)
        ensure(row?.lease === lease && row.until > now() && row.due > now(), 'STALE_VERSION')
        requireVersion(h.viewRevision, start.view)
        const { copy, tasks, lines } = await load(tx, h, copyId)
        const d = describe(copy, tasks, lines, now())
        ensure(d.id === id && row.status === 'running', 'STALE_VERSION')
        row.status = !r || r.weather === 'unavailable' ? 'failed' : 'done'
        row.conflict = !!r?.conflicts.length
        if (row.status === 'done')
          for (const a of r!.decisions) {
            if (a.action === 'rain' || a.action === 'coat')
              row.pending.push({
                actionKey: a.actionKey,
                phase: a.phase,
                action: a.action,
                variant: a.action === 'coat' ? 'layer' : a.title.includes('雨衣') ? 'raincoat' : 'gear'
              })
          }
        row.digest = digest(row.pending)
        await tx.put(id, row)
        return d.project(row)
      })
    },
    'preparation.resolve': (x) =>
      ctx.write('preparation.resolve', x, async (tx, h, prior) => {
        const result = { id: x.copyId, value: undefined }
        if (prior) return result
        const { copy, tasks, lines, rows } = await load(tx, h, x.copyId)
        requireVersion(copy.version, x.expectedVersion)
        const { t, id, project } = describe(copy, tasks, lines, now())
        ensure(t && id, 'STALE_VERSION')
        const row = await tx.get<FollowUp>(id)
        const p = project(row)
        const d = p.pending.find((d) => d.actionKey === x.actionKey)
        ensure(d && p.digest === x.digest && p.state === 'done', 'STALE_VERSION')
        if (x.choice === 'apply') {
          ;(t.checklist ??= []).push(suggestionCheck(d))
          t.version++
          t.updatedAt = new Date(now()).toISOString()
          await tx.put(t.taskId, rows.get(t.taskId)!)
        } else d.state = 'ignored'
        ;(copy.followDecisions ??= []).push(d)
        await tx.put(x.copyId, copy)
        return { ...result, changed: true }
      })
  }
}
