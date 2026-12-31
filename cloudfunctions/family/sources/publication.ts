import {
  linesOf,
  activityGroups,
  type Source,
  type PublicList,
  type Handlers,
  type PublicationRow,
  type FirstRow,
  type ClaimInfo,
  type Session
} from '@orange/contracts'
import { ensure, member, key, type Context, type Tx, type Home } from '../core/cloudbase'
import { page } from '../activity/receipt'
import { owned, reference, cardKey, type Card } from './commands'
import { copyKey, type Copy } from '../copies/materialize'
export type Publication = Omit<PublicationRow, 'classRef' | 'sourceTotal'> & {
  kind: 'publication'
  authorId: string
  generation: number
  homeFamilyId: string
  activatedAt: number
  snapshotId: string
  revision: number
  disclosureVersion?: 1
}
export const pubKey = (source: string, revision: number) => key('publication', source, String(revision))
export function snapshotLines(s: Source, list: PublicList) {
  return linesOf(
    list.title,
    s.reviewedItems.filter((r) => r.scope === 'public')
  )
}
export async function activate(ctx: Context, tx: Tx, h: Home, card: Card) {
  const id = pubKey(card.sourceId, card.sourceRevision)
  const winner = await tx.get<Publication>(id)
  if (!winner)
    await tx.insert(id, {
      kind: 'publication',
      publicationId: id,
      authorId: ctx.actorId,
      homeFamilyId: h.familyId,
      generation: member(h, ctx.actorId).membershipGeneration,
      title: card.title,
      activatedAt: ctx.now(),
      feedbackMode: card.disclosureVersion ? 'first' : 'legacy',
      disclosureVersion: card.disclosureVersion,
      sourceId: card.sourceId,
      sourceRevision: card.sourceRevision,
      snapshotId: card.snapshotId,
      revision: 0,
      claimCount: 0
    } satisfies Publication)
  const snapshotId = winner?.snapshotId ?? card.snapshotId
  return {
    publicationId: id,
    classRef: await reference(tx, ctx.actorId, 'class', snapshotId),
    won: snapshotId === card.snapshotId
  }
}
export async function openPublication(ctx: Context, tx: Tx, h: Home, id: string) {
  const p = await tx.get<Publication>(id)
  ensure(
    p?.kind === 'publication' &&
      p.publicationId === id &&
      p.authorId === ctx.actorId &&
      p.homeFamilyId === h.familyId &&
      p.generation === member(h, ctx.actorId).membershipGeneration
  )
  await owned(tx, h, ctx.actorId, p.sourceId)
  const classRef = await reference(tx, ctx.actorId, 'class', p.snapshotId)
  const card = await tx.get<Card>(cardKey(classRef))
  ensure(card?.state === 'active' && card.sourceId === p.sourceId && card.sourceRevision === p.sourceRevision)
  return { p, classRef }
}
export function publications(ctx: Context): Partial<Handlers> {
  const { actorId, access, db } = ctx
  return {
    'class.publications': async (x) => {
      const gen = await db.run(
        async (tx) => member(await access(tx, x.familyId), actorId).membershipGeneration
      )
      const all = (
        await db.query<Publication>({ kind: 'publication', authorId: actorId, homeFamilyId: x.familyId })
      )
        .filter((p) => p.generation === gen)
        .sort(
          (a, b) =>
            b.activatedAt - a.activatedAt ||
            b.sourceRevision - a.sourceRevision ||
            a.publicationId.localeCompare(b.publicationId)
        )
      const { rows, nextCursor } = page(
        all,
        key(
          'published',
          actorId,
          x.familyId,
          String(gen),
          ...all.map((p) => p.publicationId + '-' + p.claimCount)
        ),
        x.cursor
      )
      const result: PublicationRow[] = []
      for (const row of rows) {
        const { p, classRef } = await db.run(async (tx) =>
          openPublication(ctx, tx, await access(tx, x.familyId), row.publicationId)
        )
        ensure(p.claimCount === row.claimCount, 'STALE_VERSION')
        const { publicationId, sourceId, sourceRevision, title, feedbackMode, claimCount } = p
        const sourceTotal = all.filter((v) => v.sourceId === sourceId).reduce((a, v) => a + v.claimCount, 0)
        result.push({
          publicationId,
          sourceId,
          sourceRevision,
          title,
          feedbackMode,
          claimCount,
          classRef,
          sourceTotal
        })
      }
      await db.run((tx) => access(tx, x.familyId))
      return { rows: result, nextCursor }
    },
    'class.claims': async (x) => {
      const read = () =>
        db.run(async (tx) => openPublication(ctx, tx, await access(tx, x.familyId), x.publicationId))
      const { p } = await read()
      ensure(p.feedbackMode === 'first', 'REVIEW_REQUIRED')
      const all = await db.query<FirstRow>({ kind: 'firstClaim', publicationId: p.publicationId })
      ensure(all.length === p.claimCount && (await read()).p.claimCount === p.claimCount, 'STALE_VERSION')
      const rows = all
        .sort((a, b) => a.ordinal - b.ordinal)
        .map(({ ordinal, alias }) => ({ ordinal, ...(alias ? { alias } : {}), state: 'claimed' as const }))
      return {
        ...page(rows, key('claims', actorId, p.publicationId, String(p.generation)), x.cursor),
        total: p.claimCount
      }
    },
    'class.claimInfo': (x) =>
      db.run(async (tx) => {
        const h = await access(tx, x.familyId),
          card = await tx.get<Card>(cardKey(x.classRef))
        ensure(card?.state === 'active', 'LINK_UNAVAILABLE')
        const c = await tx.get<Copy>(copyKey(h.familyId, card.sourceId))
        const intent = c?.intent
        const self =
          intent &&
          intent.actorId === actorId &&
          intent.generation === member(h, actorId).membershipGeneration
        const canResume =
          c?.state === 'creating' &&
          c.snapshotId === card.snapshotId &&
          (!intent ||
            !!self ||
            !h.members.some(
              (m) =>
                m.actorId === intent.actorId &&
                m.state === 'active' &&
                m.membershipGeneration === intent.generation
            ))
        const info: ClaimInfo = {
          state: !c
            ? 'new'
            : c.state === 'creating'
              ? 'creating'
              : (c.appliedRevision ?? c.sourceRevision) < card.sourceRevision
                ? 'newer'
                : (c.appliedRevision ?? c.sourceRevision) > card.sourceRevision
                  ? 'older'
                  : 'current',
          feedbackMode: card.disclosureVersion ? 'first' : 'legacy',
          disclosureVersion: card.disclosureVersion,
          copyId: c?.copyId,
          canResume,
          resume:
            self && canResume
              ? { operationId: intent.operationId, alias: intent.alias, plans: c?.plans }
              : undefined
        }
        return info
      })
  }
}
