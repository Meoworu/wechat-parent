import { avatarSchema } from './avatar'
import * as v from 'valibot'
import { id, version } from './common'
import { nonBlank } from './fields'
import type { Command } from './commands'
import type { Caregiver, Child } from './membership'

export type Roster = {
  children: Child[]
  caregivers: (Caregiver & { invite?: { inviteId: string; version: number } })[]
}
const update = { familyId: id, operationId: id, expectedVersion: version }
export type FamilyProfile = { name?: string; avatar?: string; version: number }
export type FamilySummary = Omit<FamilyProfile, 'version'> & {
  familyId: string
  profileVersion: number
  marker: number
}
export const rosterInputs = {
  'family.directory': v.strictObject({ familyId: id }),
  'family.profile': v.strictObject({ familyId: id }),
  'family.saveProfile': v.pipe(
    v.strictObject({ ...update, name: v.nullish(nonBlank), avatar: v.nullish(avatarSchema) }),
    v.check((x) => x.name !== undefined || x.avatar !== undefined)
  ),
  'caregiver.profile': v.pipe(
    v.strictObject({
      ...update,
      caregiverId: id,
      displayName: v.nullish(v.pipe(v.string(), v.trim(), v.maxLength(20))),
      avatar: v.nullish(avatarSchema)
    }),
    v.check((x) => x.displayName !== undefined || x.avatar !== undefined)
  ),
  'caregiver.createSelf': v.strictObject({ ...update, label: nonBlank }),
  'family.identity': v.strictObject({ familyId: id }),
  'family.skipIdentity': v.strictObject(update),
  'family.roster': v.strictObject({ familyId: id }),
  'child.save': v.strictObject({
    ...update,
    childId: v.optional(id),
    nickname: nonBlank,
    avatar: v.nullish(avatarSchema)
  }),
  'child.remove': v.strictObject({ ...update, childId: id }),
  'caregiver.save': v.strictObject({
    ...update,
    caregiverId: v.optional(id),
    label: nonBlank,
    avatar: v.nullish(avatarSchema)
  }),
  'caregiver.avatar': v.strictObject({ ...update, caregiverId: id, avatar: v.nullable(avatarSchema) }),
  'caregiver.remove': v.strictObject({ ...update, caregiverId: id }),
  'caregiver.bindSelf': v.strictObject({ ...update, caregiverId: id })
}
type RosterCommands = {
  [K in keyof typeof rosterInputs]: Command<
    v.InferOutput<(typeof rosterInputs)[K]>,
    K extends 'family.directory'
      ? FamilySummary[]
      : K extends 'family.profile' | 'family.saveProfile'
        ? FamilyProfile
        : K extends 'family.identity' | 'family.skipIdentity'
          ? import('./membership').IdentityView
          : Roster
  >
}
declare module './commands' {
  interface Commands extends RosterCommands {}
}
