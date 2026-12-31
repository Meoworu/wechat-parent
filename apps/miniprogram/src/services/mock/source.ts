import {
  cardProjection,
  CommandError,
  draftLink,
  parse,
  projectList,
  requireVersion,
  snapshotSchema,
  sourceSchema,
  type Handlers,
  type Review,
  type Source,
  type TaskExtensions
} from '@orange/contracts'
import { page } from '../../../../../cloudfunctions/family/activity/receipt'
import { privateNames } from './roster'
import { claimCard, openCard, materialize } from './claim'
import { newId } from '../write'
import type { Runtime } from './runtime'
import { clone, type Database, type Store } from './store'

export function ownedSource(db: Database, runtime: Runtime, familyId: string, id: string) {
  const { actorId, membershipGeneration } = runtime.session(familyId)
  const link = db.draftLinks?.find((l) => l.sourceId === id)
  if (
    link &&
    (link.membershipGeneration !== membershipGeneration ||
      link.homeFamilyId !== familyId ||
      link.authorId !== actorId)
  )
    return
  return db.sources.find((s) => s.sourceId === id && s.homeFamilyId === familyId && s.authorId === actorId)
}
function owned(db: Database, runtime: Runtime, familyId: string, id: string) {
  const source = ownedSource(db, runtime, familyId, id)
  if (!source) throw new CommandError('FORBIDDEN')
  return source
}
function resolve(db: Database, runtime: Runtime, familyId: string, ref: string, generation: number) {
  if (runtime.session(familyId).membershipGeneration !== generation) throw new CommandError('FORBIDDEN')
  const link = db.draftLinks?.find((l) => l.draftRef === ref)
  return link && owned(db, runtime, familyId, link.sourceId)
}
function review({ sourceId, revision, title, reviewedItems, preparation }: Source): Review {
  return clone({ sourceId, revision, title, reviewedItems, preparation })
}

export function sources(store: Store, runtime: Runtime, extensions: TaskExtensions): Partial<Handlers> {
  function preview(db: Database, family: string, ref: string, version: number) {
    const card = db.cards.find((c) => c.ref === ref && c.state === 'preview')
    if (!card || (card.due ?? Infinity) <= runtime.now().getTime()) throw new CommandError('LINK_UNAVAILABLE')
    const source = owned(db, runtime, family, card.sourceId)
    requireVersion(source.revision, version)
    requireVersion(card.sourceRevision, version)
    return card
  }
  return {
    'card.resolve': (x) =>
      runtime.run(() => {
        const db = store.data
        const { familyId } = x
        const session = runtime.session(familyId)
        const source =
          'sourceId' in x
            ? owned(db, runtime, familyId, x.sourceId)
            : 'draftRef' in x
              ? resolve(db, runtime, familyId, x.draftRef, session.membershipGeneration)
              : undefined
        const task =
          'taskId' in x ? db.tasks.find((t) => t.familyId === familyId && t.taskId === x.taskId) : undefined
        if ('taskId' in x && !task) throw new CommandError('FORBIDDEN')
        const id = 'copyId' in x ? x.copyId : task?.copyId
        const copy = db.copies.find(
          (c) => c.familyId === familyId && (source ? c.sourceId === source.sourceId : c.copyId === id)
        )
        if ((id && !copy) || (task && copy?.state === 'creating')) throw new CommandError('FORBIDDEN')
        return cardProjection(source, copy, false, task)
      }),
    'class.open': openCard(store, runtime),
    'class.claimInfo': (x) =>
      runtime.run(() => {
        runtime.session(x.familyId)
        const card = store.data.cards.find((c) => c.ref === x.classRef && c.state === 'active')
        if (!card) throw new CommandError('LINK_UNAVAILABLE')
        const c = store.data.copies.find((c) => c.familyId === x.familyId && c.sourceId === card.sourceId)
        const intent = c?.intent
        const self =
          intent &&
          intent.actorId === runtime.actor &&
          intent.generation === runtime.session().membershipGeneration
        const canResume =
          c?.state === 'creating' &&
          c.snapshotId === card.snapshotId &&
          (!intent ||
            self ||
            !runtime.memberships.some(
              (m) =>
                m.familyId === x.familyId &&
                m.actorId === intent.actorId &&
                m.state === 'active' &&
                m.membershipGeneration === intent.generation
            ))
        return {
          canResume,
          resume:
            self && canResume
              ? { operationId: intent.operationId, alias: intent.alias, plans: intent.plans }
              : undefined,
          state: !c
            ? 'new'
            : c.state === 'creating'
              ? 'creating'
              : c.sourceRevision < card.sourceRevision
                ? 'newer'
                : c.sourceRevision > card.sourceRevision
                  ? 'older'
                  : 'current',
          copyId: c?.copyId,
          feedbackMode: card.disclosureVersion ? 'first' : 'legacy',
          disclosureVersion: card.disclosureVersion
        } as import('@orange/contracts').ClaimInfo
      }),
    'class.publications': (x) =>
      runtime.run(() => {
        const scope = runtime.session(x.familyId)
        const db = store.data
        const cards = db.cards
          .filter(
            (c) =>
              c.state === 'active' &&
              (!c.generation || c.generation === scope.membershipGeneration) &&
              ownedSource(db, runtime, x.familyId, c.sourceId)
          )
          .reverse()
        return page(
          cards.map((c) => ({
            title: c.title,
            sourceId: c.sourceId,
            sourceRevision: c.sourceRevision,
            publicationId: c.snapshotId,
            classRef: c.ref,
            feedbackMode: c.disclosureVersion ? ('first' as const) : ('legacy' as const),
            claimCount: c.claims?.length ?? 0,
            sourceTotal: cards
              .filter((v) => v.sourceId === c.sourceId)
              .reduce((n, v) => n + (v.claims?.length ?? 0), 0)
          })),
          JSON.stringify([scope, cards.map((c) => [c.snapshotId, c.claims?.length])]),
          x.cursor
        )
      }),
    'class.claims': (x) =>
      runtime.run(() => {
        const scope = runtime.session(x.familyId)
        const card = store.data.cards.find((c) => c.snapshotId === x.publicationId && c.state === 'active')
        if (!card || card.generation !== scope.membershipGeneration) throw new CommandError('FORBIDDEN')
        owned(store.data, runtime, x.familyId, card.sourceId)
        if (!card.disclosureVersion) throw new CommandError('REVIEW_REQUIRED')
        return {
          ...page(card.claims ?? [], JSON.stringify([scope, x.publicationId]), x.cursor),
          total: card.claims?.length ?? 0
        }
      }),
    'source.resolveDraft': (x) =>
      runtime.run(() => {
        const source = resolve(store.data, runtime, x.familyId, x.draftRef, x.membershipGeneration)
        if (!source) return { state: 'new' as const }
        const copy = store.data.copies.find(
          (c) => c.sourceId === source.sourceId && c.familyId === x.familyId
        )
        return {
          state: 'saved' as const,
          review: review(source),
          claim: copy && { copyId: copy.copyId, state: copy.state, alreadyClaimed: true }
        }
      }),
    'source.read': (x) => runtime.run(() => review(owned(store.data, runtime, x.familyId, x.sourceId))),
    'source.save': (x) =>
      store.write(runtime, 'source.save', x, (db) => {
        if (x.draftRef && resolve(db, runtime, x.familyId, x.draftRef, x.membershipGeneration!))
          throw new CommandError('STALE_VERSION')
        const old = x.sourceId ? owned(db, runtime, x.familyId, x.sourceId) : undefined
        requireVersion(old?.revision ?? 0, x.revision)
        if (
          old?.reviewedItems.some(
            (o) =>
              o.scope === 'home' && x.reviewedItems.some((r) => r.itemId === o.itemId && r.scope === 'public')
          )
        )
          throw new CommandError('FORBIDDEN')
        const revision = x.revision + 1
        const source = parse(sourceSchema, {
          sourceId: old?.sourceId ?? newId(),
          revision,
          version: revision,
          authorId: runtime.actor,
          homeFamilyId: x.familyId,
          updatedAt: runtime.now().toISOString(),
          title: x.title,
          reviewedItems: x.reviewedItems,
          preparation: x.preparation ?? old?.preparation
        })
        if (old) {
          db.sources[db.sources.indexOf(old)] = source
          db.cards = db.cards.filter((c) => c.sourceId !== old.sourceId || c.state !== 'preview')
        } else {
          db.sources.push(source)
          if (x.draftRef) {
            db.draftLinks ??= []
            db.draftLinks.push(
              parse(draftLink, {
                draftRef: x.draftRef,
                membershipGeneration: x.membershipGeneration,
                authorId: source.authorId,
                homeFamilyId: source.homeFamilyId,
                sourceId: source.sourceId
              })
            )
          }
        }
        return review(source)
      }),
    'class.preview': (x) =>
      store.write(runtime, 'class.preview', x, (db) => {
        const source = owned(db, runtime, x.familyId, x.sourceId)
        requireVersion(source.revision, x.expectedVersion)
        const list = projectList(source, privateNames(db, x.familyId))
        const ref = 'class-' + newId() + newId()
        const snapshot = parse(snapshotSchema, {
          snapshotId: newId(),
          sourceId: source.sourceId,
          sourceRevision: source.revision,
          title: list.title,
          publicItems: list.items,
          state: 'preview',
          refDigest: newId()
        })
        db.cards = db.cards.filter((c) => c.state !== 'expired')
        db.cards.push({
          ...snapshot,
          ref,
          generation: runtime.session(x.familyId).membershipGeneration,
          disclosureVersion: x.disclosureVersion,
          due: runtime.now().getTime() + 86400000,
          stableKeys: source.reviewedItems.filter((r) => r.scope === 'public').map((r) => r.itemId)
        })
        return { list, previewRef: ref }
      }),
    'class.cancel': (x) =>
      store.write(runtime, 'class.cancel', x, (db) => {
        preview(db, x.familyId, x.previewRef, x.expectedVersion).state = 'expired'
      }),
    'class.activate': (x) =>
      store.write(runtime, 'class.activate', x, (db) => {
        const card = preview(db, x.familyId, x.previewRef, x.expectedVersion)
        const source = owned(db, runtime, x.familyId, card.sourceId)
        projectList(source, privateNames(db, x.familyId))
        const winner =
          db.cards.find(
            (c) =>
              c.sourceId === card.sourceId && c.sourceRevision === card.sourceRevision && c.state === 'active'
          ) ?? card
        winner.state = 'active'
        return { classRef: winner.ref, publicationId: winner.snapshotId }
      }),
    'checklist.claim': (x) =>
      store.write(runtime, 'checklist.claim', x, (db) => {
        if ('classRef' in x) {
          const card = db.cards.find((c) => c.ref === x.classRef && c.state === 'active')
          if (!card) throw new CommandError('LINK_UNAVAILABLE')
          const prior = db.copies.find((c) => c.familyId === x.familyId && c.sourceId === card.sourceId)
          if (prior?.state === 'creating' && prior.snapshotId !== card.snapshotId)
            return { copyId: prior.copyId, state: prior.state, alreadyClaimed: true }
          if (card.disclosureVersion && prior?.state !== 'ready' && x.disclosureVersion !== 1)
            throw new CommandError('REVIEW_REQUIRED')
          const old = prior?.intent
          const valid =
            old &&
            runtime.memberships.some(
              (m) =>
                m.familyId === x.familyId &&
                m.actorId === old.actorId &&
                m.membershipGeneration === old.generation &&
                m.state === 'active'
            )
          if (
            valid &&
            (old.actorId !== runtime.actor || old.operationId !== x.operationId || old.alias !== x.alias)
          )
            throw new CommandError('REVIEW_REQUIRED')
          const value = claimCard(db, runtime, extensions, x.familyId, x.classRef, old?.plans ?? x.plans)
          const copy = db.copies.find((c) => c.copyId === value.copyId)!
          if (copy.state === 'creating') {
            copy.intent = {
              actorId: runtime.actor,
              generation: runtime.session().membershipGeneration,
              operationId: x.operationId,
              alias: x.alias,
              plans: old?.plans ?? x.plans
            }
            return value
          }
          delete copy.intent
          const source = db.sources.find((s) => s.sourceId === card.sourceId)
          if (
            (!value.alreadyClaimed || !!old) &&
            card.disclosureVersion &&
            source &&
            source.homeFamilyId !== x.familyId &&
            source.authorId !== runtime.actor
          ) {
            const rows = (card.claims ??= [])
            rows.push({ ordinal: rows.length + 1, alias: x.alias || undefined, state: 'claimed' })
          }
          return value
        }
        const source = owned(db, runtime, x.familyId, x.sourceId)
        requireVersion(source.revision, x.expectedVersion)
        return materialize(
          db,
          runtime,
          extensions,
          x.familyId,
          source.sourceId,
          source.revision,
          source.title,
          source.reviewedItems,
          undefined,
          x.plans
        )
      })
  }
}
