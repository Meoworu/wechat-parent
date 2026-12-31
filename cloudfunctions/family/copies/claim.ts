import { parse, publicList, type Handlers } from '@orange/contracts'
import { key, ensure, member, type Context, type Tx } from '../core/cloudbase'
import { cardKey, type Card } from '../sources/commands'
import { copyKey, materialize } from './materialize'
async function active(tx: Tx, ref: string) {
  const card = await tx.get<Card>(cardKey(ref))
  ensure(card?.state === 'active', 'LINK_UNAVAILABLE')
  return card
}
export async function claimCard(
  ctx: Context,
  tx: Tx,
  h: import('../core/cloudbase').Home,
  x: Extract<import('@orange/contracts').Input<'checklist.claim'>, { classRef: string }>
) {
  const { snapshotId, sourceId, sourceRevision, publicItems, title, disclosureVersion, lines } = await active(
    tx,
    x.classRef
  )
  const id = copyKey(h.familyId, sourceId)
  const old = await tx.get<import('./materialize').Copy>(id)
  let intent
  if (old?.state === 'creating' && old.snapshotId !== snapshotId)
    return { value: { copyId: id, state: old.state, alreadyClaimed: true }, id }
  if (disclosureVersion && old?.state !== 'ready') {
    ensure(x.disclosureVersion === disclosureVersion, 'REVIEW_REQUIRED')
    const generation = member(h, ctx.actorId).membershipGeneration
    intent = {
      actorId: ctx.actorId,
      generation,
      alias: x.alias || undefined,
      disclosureVersion,
      operationId: x.operationId
    }
    const prior = old?.intent
    if (old && prior) {
      const valid = h.members.some(
        (m) =>
          m.actorId === prior.actorId && m.state === 'active' && m.membershipGeneration === prior.generation
      )
      if (valid)
        ensure(
          prior.actorId === ctx.actorId &&
            prior.operationId === x.operationId &&
            prior.alias === intent.alias,
          'REVIEW_REQUIRED'
        )
      else {
        old.intent = intent
        await tx.put(id, old)
      }
    }
  }
  return materialize(
    ctx,
    tx,
    h,
    {
      title,
      snapshotId,
      sourceId,
      sourceRevision,
      notice: { title, items: publicItems },
      items: publicItems,
      intent,
      lines
    },
    x.plans
  )
}
export function publicCommands(ctx: Context): Partial<Handlers> {
  return {
    'class.open': (x) =>
      ctx.db.run(async (tx) => {
        const card = await active(tx, x.classRef)
        const { actorId, familyId } = await ctx.session(tx)
        const copy = await tx.get<{ state: string }>(copyKey(familyId, card.sourceId))
        if (card.author !== actorId) {
          const id = key('visit', actorId, card.snapshotId)
          if (!(await tx.get(id)))
            await tx.put(id, { kind: 'visit', snapshotId: card.snapshotId, at: ctx.now() })
        }
        return {
          claimed: copy?.state === 'ready',
          list: parse(publicList, { title: card.title, items: card.publicItems })
        }
      })
  }
}
