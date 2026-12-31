import type { Copy } from './materialize'
import { pubKey, type Publication } from '../sources/publication'
import { key, ensure, member, type Context, type Home, type Tx } from '../core/cloudbase'

export async function finishClaim(ctx: Context, tx: Tx, h: Home, c: Copy) {
  const intent = c.intent!
  ensure(intent.actorId === ctx.actorId && member(h, ctx.actorId).membershipGeneration === intent.generation)
  const publicationId = pubKey(c.sourceId, c.sourceRevision)
  await tx.lockActivity?.(publicationId)
  const p = await tx.get<Publication>(publicationId)
  ensure(
    p?.feedbackMode === 'first' &&
      p.snapshotId === c.snapshotId &&
      p.disclosureVersion === intent.disclosureVersion
  )
  if (p.homeFamilyId === h.familyId || p.authorId === ctx.actorId) return
  const id = key('firstClaim', c.sourceId, h.familyId)
  if (await tx.get(id)) return
  const ordinal = p.claimCount + 1
  await tx.insert(id, {
    kind: 'firstClaim',
    sourceId: c.sourceId,
    familyId: h.familyId,
    publicationId,
    firstSnapshotId: c.snapshotId,
    ordinal,
    alias: intent.alias,
    claimedAt: ctx.now()
  })
  await tx.put(publicationId, { ...p, claimCount: ordinal, revision: p.revision + 1 })
}
