import { tripReview } from './travel'
import { prepare } from '@orange/family-agent'
import {
  activityGroups,
  preparationIndex,
  suggestionCheck,
  requireVersion,
  retained,
  type Handlers
} from '@orange/contracts'
import { ensure, member } from '../core/cloudbase'
import type { Context } from '../core/cloudbase'
import { taskIdFor, find } from '../tasks/commands'
import { ready, verifyDraft } from './preparation'

export function apply(ctx: Context): Partial<Handlers> {
  return {
    'preparation.apply': (x) =>
      ctx.write('preparation.apply', x, async (tx, h, prior) => {
        const { familyId, copyId, preparation: p } = x
        const copy = await ready(tx, h, copyId)
        const result = (more: boolean, changed: boolean) => ({
          id: copyId,
          changed,
          value: { copyId, alreadyClaimed: !!prior, state: more ? ('creating' as const) : ('ready' as const) }
        })
        if (prior && !copy.applying) return result(false, false)
        if (!copy.applying) {
          requireVersion(copy.version, x.expectedVersion)
          requireVersion(copy.version, p.version)
          requireVersion(h.agentRevision, p.revision)
          ensure(!copy.preparation, 'STALE_VERSION')
          verifyDraft(h, p)
          const allowed = prepare(copy.notice!, [], p.childId)
          if (p.tripReview) {
            const review = await tripReview(ctx, tx, h, p.tripReview)
            ensure(review.copyId === copyId)
            allowed.decisions.push(...review.decisions)
          }
          ensure(
            p.scene === allowed.scene &&
              p.decisions.every((d) => allowed.decisions.some((a) => a.actionKey === d.actionKey)),
            'INVALID_INPUT'
          )
          copy.preparation = {
            ...p,
            tripReview: undefined,
            anchor: copyId,
            state: 'active',
            version: p.version + 1
          }
          copy.applying = {
            operationId: x.operationId,
            actor: ctx.actorId,
            generation: member(h, ctx.actorId).membershipGeneration
          }
          copy.version++
        } else {
          ensure(
            copy.applying.operationId === x.operationId &&
              copy.applying.actor === ctx.actorId &&
              copy.applying.generation === member(h, ctx.actorId).membershipGeneration,
            'STALE_VERSION'
          )
        }
        const record = copy.preparation!
        const remaining = record.decisions.filter((d) => retained(d) && !d.taskId)
        if (remaining.length) {
          const notice = copy.notice!
          const index =
            copy.activityIndex ?? preparationIndex(notice.items, activityGroups(notice.title, notice.items))
          ensure(index !== undefined, 'INVALID_INPUT')
          const taskId = taskIdFor(familyId, 'row-' + index, copyId)
          const row = await find(tx, h, taskId)
          ensure(row.task.copyId === copyId)
          const checklist = (row.task.checklist ??= [])
          for (const d of remaining.slice(0, 4)) {
            const check = suggestionCheck(d)
            if (!checklist.some((c) => c.itemId === check.itemId)) checklist.push(check)
            d.taskId = taskId
          }
          row.task.updatedAt = new Date(ctx.now()).toISOString()
          await tx.put(taskId, row)
        }
        const more = remaining.length > 4
        if (!more) {
          delete copy.applying
          h.offers = h.offers?.filter((id) => id !== copyId)
        }
        await tx.put(copyId, copy)
        return result(more, true)
      })
  }
}
