import * as v from 'valibot'
import { id, version, scheduleTime } from './common'
import type { Command } from './commands'
import { draftRef, membershipGeneration, reviewFields, type Review } from './source'
import type { PublicList } from './public-list'

const plan = v.strictObject({
  index: version,
  childId: v.optional(id),
  homeSchedule: v.optional(scheduleTime)
})
export type ClaimPlan = v.InferOutput<typeof plan>
const plans = v.optional(v.array(plan))
const write = { familyId: id, operationId: id }
const update = { ...write, expectedVersion: version }
const preview = v.strictObject({ ...update, previewRef: id })
export const listInputs = {
  'source.resolveDraft': v.strictObject({ familyId: id, draftRef, membershipGeneration }),
  'source.save': v.pipe(
    v.strictObject({
      ...write,
      ...reviewFields,
      sourceId: v.optional(id),
      revision: version,
      draftRef: v.optional(draftRef),
      membershipGeneration: v.optional(membershipGeneration)
    }),
    v.check((x) => x.reviewedItems.every((r) => !r.itemId.startsWith('prep_'))),
    v.check((x) =>
      x.draftRef === undefined
        ? x.membershipGeneration === undefined
        : x.membershipGeneration !== undefined && !x.sourceId && x.revision === 0
    )
  ),
  'class.open': v.strictObject({ classRef: id }),
  'source.read': v.strictObject({ familyId: id, sourceId: id }),
  'class.preview': v.strictObject({ ...update, sourceId: id, disclosureVersion: v.optional(v.literal(1)) }),
  'class.claimInfo': v.strictObject({ familyId: id, classRef: id }),
  'class.publications': v.strictObject({ familyId: id, cursor: v.optional(id) }),
  'class.claims': v.strictObject({ familyId: id, publicationId: id, cursor: v.optional(id) }),
  'class.activate': preview,
  'class.cancel': preview,
  'checklist.claim': v.union([
    v.strictObject({ ...update, sourceId: id, plans }),
    v.strictObject({
      ...write,
      classRef: id,
      plans,
      disclosureVersion: v.optional(v.literal(1)),
      alias: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(16)))
    })
  ])
}
type Args<K extends keyof typeof listInputs> = v.InferOutput<(typeof listInputs)[K]>
export type Preview = { previewRef: string; list: PublicList }
export type Claim = { copyId: string; state: 'creating' | 'ready'; alreadyClaimed: boolean }
export type ClaimResume = { operationId: string; expectedVersion: number; plans?: ClaimPlan[] }
export type ClaimInfo = {
  state: 'new' | 'creating' | 'current' | 'older' | 'newer'
  feedbackMode: 'legacy' | 'first'
  disclosureVersion?: 1
  copyId?: string
  canResume?: boolean
  resume?: { operationId: string; alias?: string; plans?: ClaimPlan[] }
}
export type PublicationRow = {
  sourceId: string
  sourceRevision: number
  publicationId: string
  title: string
  classRef: string
  feedbackMode: ClaimInfo['feedbackMode']
  claimCount: number
  sourceTotal: number
}
export type FirstRow = { ordinal: number; alias?: string; state: 'claimed' }
export type Page<T> = { rows: T[]; nextCursor?: string }
declare module './commands' {
  interface Commands {
    'source.resolveDraft': Command<
      Args<'source.resolveDraft'>,
      { state: 'new' } | { state: 'saved'; review: Review; claim?: Claim; resume?: ClaimResume }
    >
    'source.save': Command<Args<'source.save'>, Review>
    'class.open': Command<Args<'class.open'>, { list: PublicList; claimed: boolean }>
    'source.read': Command<Args<'source.read'>, Review>
    'class.preview': Command<Args<'class.preview'>, Preview>
    'class.activate': Command<Args<'class.activate'>, { classRef: string; publicationId?: string }>
    'class.claimInfo': Command<Args<'class.claimInfo'>, ClaimInfo>
    'class.publications': Command<Args<'class.publications'>, Page<PublicationRow>>
    'class.claims': Command<Args<'class.claims'>, Page<FirstRow> & { total: number }>
    'class.cancel': Command<Args<'class.cancel'>, void>
    'checklist.claim': Command<Args<'checklist.claim'>, Claim>
  }
}
