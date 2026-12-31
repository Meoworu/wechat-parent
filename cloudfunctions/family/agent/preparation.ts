import { prepare } from '@orange/family-agent'
import {
  requireVersion,
  type Handlers,
  type Hint,
  type Notice,
  type PreparationDraft,
  type Preference
} from '@orange/contracts'
import { ensure, member, key, type Tx, type Home, type Context } from '../core/cloudbase'
import { owned } from '../sources/commands'
import type { Copy } from '../copies/materialize'
import { todayAt } from '../tasks/commands'
import { settings, valid, type Entry } from './repository'
import { change } from './policy'

export function preferences(h: Home, entries: Entry[], now: number) {
  const list: Preference[] = []
  for (const e of entries)
    if (e.type === 'preference' && valid(h, e, now)) {
      const { childId, scene, action, title } = e.value
      list.push({ childId, scene, action, title })
    }
  return list
}
export async function ready(tx: Tx, h: Home, copyId: string) {
  const copy = await tx.get<Copy>(copyId)
  ensure(
    copy?.familyId === h.familyId &&
      copy.copyId === copyId &&
      copy.state === 'ready' &&
      !copy.cancelled &&
      copy.snapshotId &&
      copy.notice
  )
  return copy
}
export function checkChild(h: Home, childId?: string) {
  if (childId) ensure(h.roster.children.some((c) => c.childId === childId))
  return childId ?? (h.roster.children.length === 1 ? h.roster.children[0].childId : undefined)
}
export function verifyDraft(h: Home, p: PreparationDraft) {
  checkChild(h, p.childId)
  ensure(
    p.decisions.every((d) => d.actionKey === [p.childId ?? 'all', d.action, d.phase].join('_')),
    'INVALID_INPUT'
  )
}
export function preparation(ctx: Context): Partial<Handlers> {
  return {
    'preparation.preference': (x) =>
      change(ctx, 'preparation.preference', x, async (tx, h) => {
        const { familyId, childId, scene, action, title } = x
        checkChild(h, childId)
        ensure(scene !== 'other', 'INVALID_INPUT')
        const id = key('preference', familyId, childId, scene, action)
        if (!title) {
          if (await tx.get(id)) await tx.remove(id)
          return
        }
        await tx.put(id, {
          id,
          kind: 'agent',
          familyId,
          type: 'preference',
          value: { childId, scene, action, title, epoch: settings(h).epoch, scopeEpoch: h.agentRevision + 1 }
        } satisfies Entry)
      }),
    'preparation.preview': async (x) => {
      ensure(process.env.ORANGE_PREPARATION !== 'off', 'MANUAL_AVAILABLE')
      const { familyId } = x
      const start = await ctx.db.run((tx) => ctx.access(tx, familyId))
      const entries = await ctx.db.query<Entry>({ familyId, kind: 'agent' })
      return ctx.db.run(async (tx) => {
        const h = await ctx.access(tx, familyId)
        requireVersion(h.agentRevision, start.agentRevision)
        let notice: Notice,
          hints: Hint[] = [],
          version = 1
        let child = x.childId
        if ('copyId' in x) {
          const copy = await ready(tx, h, x.copyId)
          version = copy.version
          if (copy.preparation) {
            const { childId, scene } = copy.preparation
            if (
              copy.applying &&
              copy.applying.actor === ctx.actorId &&
              copy.applying.generation === member(h, ctx.actorId).membershipGeneration
            ) {
              const { anchor, state, decisions, ...p } = copy.preparation
              const preparation = {
                ...p,
                version: p.version - 1,
                decisions: decisions.map(({ taskId, ...d }) => d)
              }
              return {
                ...preparation,
                resume: {
                  familyId,
                  copyId: x.copyId,
                  operationId: copy.applying.operationId,
                  expectedVersion: preparation.version,
                  preparation
                }
              }
            }
            return { version, revision: h.agentRevision, childId, scene, decisions: [] }
          }
          notice = copy.notice!
          child ??= copy.childId
        } else if ('sourceId' in x) {
          const source = await owned(tx, h, ctx.actorId, x.sourceId)
          if (source.preparation) return source.preparation
          notice = { title: source.title, items: source.reviewedItems }
        } else {
          notice = x.notice
          hints = x.hints ?? []
        }
        const childId = checkChild(h, child)
        return {
          ...prepare(notice, hints, childId, preferences(h, entries, ctx.now()), todayAt(ctx.now())),
          version,
          revision: h.agentRevision
        }
      })
    }
  }
}
