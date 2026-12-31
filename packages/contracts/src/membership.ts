import { avatarSchema } from './avatar'
import * as v from 'valibot'
import { nonBlank } from './fields'
import { id, version, recordFields, CommandError, type ID } from './common'

const state = v.picklist(['active', 'removed'])
export const membershipSchema = v.strictObject({
  ...recordFields,
  actorId: id,
  role: v.picklist(['owner', 'member']),
  state,
  caregiverId: v.optional(id),
  membershipGeneration: v.pipe(version, v.minValue(1))
})
export const childSchema = v.strictObject({
  ...recordFields,
  childId: id,
  nickname: nonBlank,
  avatar: v.optional(avatarSchema),
  state
})
export const caregiverSchema = v.strictObject({
  ...recordFields,
  caregiverId: id,
  label: nonBlank,
  avatar: v.optional(avatarSchema),
  displayName: v.optional(nonBlank),
  memberRef: v.optional(id)
})
export type Membership = v.InferOutput<typeof membershipSchema>
export type Child = v.InferOutput<typeof childSchema>
export type Caregiver = v.InferOutput<typeof caregiverSchema>

export function selectFamily(actorId: ID, familyId: ID, memberships: readonly Membership[]) {
  const member = memberships.find(
    (m) => m.actorId === actorId && m.familyId === familyId && m.state === 'active'
  )
  if (!member) throw new CommandError('FORBIDDEN')
  return member
}

export type IdentityView = { membershipVersion: number } & (
  { state: 'bound'; caregiverId: string } | { state: 'prompt' | 'skipped' }
)
