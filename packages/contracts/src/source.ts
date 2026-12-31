import {preparationSchema} from './preparation'
import * as v from 'valibot'
import { id, version } from './common'
import { nonBlank } from './fields'
import { factFields, noConflict } from './notice'

export const draftRef = v.pipe(id, v.maxLength(128))
export const membershipGeneration = v.pipe(version, v.minValue(1))
export const draftLink = v.strictObject({
  draftRef, membershipGeneration, sourceId: id, homeFamilyId: id, authorId: id
})
export type DraftLink = v.InferOutput<typeof draftLink>

export const reviewItem = v.pipe(v.strictObject({
  ...factFields, itemId: id, scope: v.picklist(['public','home'])
}), v.check(x => noConflict(x)))
export type ReviewItem = v.InferOutput<typeof reviewItem>
export const reviewFields = {
  preparation:v.optional(preparationSchema),
  title: nonBlank,
  reviewedItems: v.pipe(v.array(reviewItem), v.minLength(1),
    v.check(rows => new Set(rows.map(r => r.itemId)).size === rows.length))
}
export const sourceSchema = v.strictObject({
  ...reviewFields, sourceId: id, authorId: id, homeFamilyId: id,
  revision: v.pipe(version, v.minValue(1)), version, updatedAt: v.pipe(v.string(), v.isoTimestamp())
})
export type Source = v.InferOutput<typeof sourceSchema>
export type Review = Pick<Source, 'sourceId'|'revision'|'reviewedItems'|'title'|'preparation'>
