import { activate, publications, snapshotLines } from './publication'
import { verifyDraft } from '../agent/preparation'
import {
  parse,
  projectList,
  requireVersion,
  sourceSchema,
  type DraftLink,
  type Handlers,
  type Snapshot,
  type Source
} from '@orange/contracts'
import {
  appId,
  ensure,
  key,
  member,
  randomId,
  type Account,
  type Context,
  type Home,
  type Tx
} from '../core/cloudbase'
import { copyKey, type Copy } from '../copies/materialize'
import { digest } from '../agent/receipts'

type PrivateSource = Source & { generation: number }
export type Card = Snapshot & {
  disclosureVersion?: 1
  lines?: ReturnType<typeof snapshotLines>
  author: string
  expiresAt: number
}
export async function owned(tx: Tx, h: Home, actor: string, id: string) {
  const s = await tx.get<PrivateSource>(key('source', id))
  ensure(
    s?.sourceId === id &&
      s.homeFamilyId === h.familyId &&
      s.authorId === actor &&
      s.generation === member(h, actor).membershipGeneration
  )
  return s
}
// 同一卡片在本应用只有一个占位。换账号也必须命中原关联并拒绝访问。
const draftKey = (ref: string) => key('draft', appId, ref)
export async function linked(tx: Tx, h: Home, actor: string, ref: string) {
  const link = await tx.get<DraftLink>(draftKey(ref))
  if (!link) return
  ensure(
    link.draftRef === ref &&
      link.authorId === actor &&
      link.homeFamilyId === h.familyId &&
      link.membershipGeneration === member(h, actor).membershipGeneration
  )
  return owned(tx, h, actor, link.sourceId)
}
function review({ revision, sourceId, title, reviewedItems, preparation }: Source) {
  return { revision, sourceId, title, reviewedItems, preparation }
}
function project(s: Source, h: Home) {
  const { children, caregivers } = h.roster
  return projectList(s, [
    h.profile?.name ?? '',
    ...children.map((c) => c.nickname),
    ...caregivers.flatMap((c) => [c.label, c.displayName ?? ''])
  ])
}
export async function reference(tx: Tx, actor: string, type: string, id: string) {
  const a = await tx.get<Account>(actor)
  ensure(a)
  return digest([type, id, a.secret]).slice(0, 48)
}
export const cardKey = (ref: string) => key('class', ref)
export function sources(ctx: Context): Partial<Handlers> {
  const { actorId, write, db, access, now } = ctx
  async function change(
    tx: Tx,
    h: Home,
    x: { previewRef: string; expectedVersion: number },
    active: boolean,
    replay: boolean
  ) {
    const id = cardKey(x.previewRef),
      card = await tx.get<Card>(id)
    ensure(card && card.author === actorId, 'LINK_UNAVAILABLE')
    const s = await owned(tx, h, actorId, card.sourceId)
    requireVersion(card.sourceRevision, x.expectedVersion)
    if (active && card.state === 'active') return activate(ctx, tx, h, card)
    if (replay && !active && card.state === 'expired') return
    ensure(card.state === 'preview' && card.expiresAt > now(), 'LINK_UNAVAILABLE')
    if (active) {
      requireVersion(s.revision, x.expectedVersion)
      project(s, h)
      const result = await activate(ctx, tx, h, card)
      if (result.won) await tx.put(id, { ...card, state: 'active' })
      return result
    }
    await tx.put(id, { ...card, state: 'expired' })
  }
  return {
    ...publications(ctx),
    'source.resolveDraft': (x) =>
      db.run(async (tx) => {
        const h = await access(tx, x.familyId)
        ensure(member(h, actorId).membershipGeneration === x.membershipGeneration)
        const source = await linked(tx, h, actorId, x.draftRef)
        if (!source) return { state: 'new' as const }
        const saved = { state: 'saved' as const, review: review(source) }
        const copyId = copyKey(h.familyId, source.sourceId)
        const copy = await tx.get<Copy>(copyId)
        if (!copy) return saved
        ensure(copy.familyId === h.familyId && copy.sourceId === source.sourceId && copy.copyId === copyId)
        const claim = { copyId, state: copy.state, alreadyClaimed: true }
        if (copy.state !== 'creating' || !copy.operationId) return { ...saved, claim }
        ensure(copy.author === actorId)
        return {
          ...saved,
          claim,
          resume: {
            operationId: copy.operationId,
            expectedVersion: copy.sourceRevision,
            plans: copy.plans
          }
        }
      }),
    'source.read': (x) =>
      db.run(async (tx) => review(await owned(tx, await access(tx, x.familyId), actorId, x.sourceId))),
    'source.save': (x) =>
      write('source.save', x, async (tx, h, previous) => {
        if (x.draftRef) {
          const bound = await linked(tx, h, actorId, x.draftRef)
          if (previous) {
            ensure(bound && bound.sourceId === previous.resultId)
            return { id: bound.sourceId, value: review(bound) }
          }
          ensure(!bound, 'STALE_VERSION')
        }
        if (previous)
          return { id: previous.resultId, value: review(await owned(tx, h, actorId, previous.resultId)) }
        const old = x.sourceId ? await owned(tx, h, actorId, x.sourceId) : undefined
        requireVersion(old?.revision ?? 0, x.revision)
        const hidden = new Set(old?.reviewedItems.filter((i) => i.scope === 'home').map((i) => i.itemId))
        ensure(!x.reviewedItems.some((i) => hidden.has(i.itemId) && i.scope === 'public'), 'FORBIDDEN')
        if (x.preparation) {
          verifyDraft(h, x.preparation)
          if (!old?.preparation) requireVersion(h.agentRevision, x.preparation.revision)
        }
        const sourceId = old?.sourceId ?? randomId(),
          revision = x.revision + 1
        const s = parse(sourceSchema, {
          sourceId,
          revision,
          version: revision,
          updatedAt: new Date(now()).toISOString(),
          title: x.title,
          reviewedItems: x.reviewedItems,
          preparation: x.preparation ?? old?.preparation,
          homeFamilyId: h.familyId,
          authorId: actorId
        })
        if (old) {
          // PG 的两个事务可能读到同一旧值。原子递增后比对实际版本，竞争失败整笔回滚。
          await tx.incrementRevision(key('source', sourceId))
          requireVersion((await owned(tx, h, actorId, sourceId)).revision, revision)
        }
        await tx.put(key('source', sourceId), { ...s, generation: member(h, actorId).membershipGeneration })
        if (x.draftRef)
          await tx.insert(draftKey(x.draftRef), {
            draftRef: x.draftRef,
            sourceId,
            homeFamilyId: h.familyId,
            authorId: actorId,
            membershipGeneration: member(h, actorId).membershipGeneration
          } satisfies DraftLink)
        return { value: review(s), id: sourceId }
      }),
    'class.preview': (x) =>
      write('class.preview', x, async (tx, h, previous) => {
        ensure(process.env.ORANGE_PUBLICATION !== 'off', 'UNAVAILABLE')
        const s = await owned(tx, h, actorId, x.sourceId)
        requireVersion(s.revision, x.expectedVersion)
        const list = project(s, h),
          id = previous?.resultId ?? randomId(),
          previewRef = await reference(tx, actorId, 'class', id)
        if (previous)
          ensure((await tx.get<Card>(cardKey(previewRef)))?.state === 'preview', 'LINK_UNAVAILABLE')
        else
          await tx.put(cardKey(previewRef), {
            disclosureVersion: x.disclosureVersion,
            lines: snapshotLines(s, list),
            snapshotId: id,
            sourceId: s.sourceId,
            sourceRevision: s.revision,
            refDigest: digest(previewRef),
            author: actorId,
            title: list.title,
            publicItems: list.items,
            state: 'preview',
            expiresAt: now() + 86400000
          } satisfies Card)
        return { id, value: { list, previewRef } }
      }),
    'class.cancel': (x) =>
      write('class.cancel', x, async (tx, h, r) => {
        await change(tx, h, x, false, !!r)
        return { value: undefined, id: cardKey(x.previewRef) }
      }),
    'class.activate': (x) =>
      write('class.activate', x, async (tx, h, r) => {
        ensure(process.env.ORANGE_PUBLICATION !== 'off', 'UNAVAILABLE')
        const result = await change(tx, h, x, true, !!r)
        ensure(result)
        const { classRef, publicationId } = result
        return { value: { classRef, publicationId }, id: cardKey(classRef) }
      })
  }
}
