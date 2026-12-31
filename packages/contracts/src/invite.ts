import { nonBlank } from './fields'
import { avatarSchema } from './avatar'
import * as v from 'valibot'
import { id, recordFields, version } from './common'
import type { Command } from './commands'
import type { Roster } from './roster'

const intro = v.optional(
  v.strictObject({ profileVersion: v.optional(version), childrenVersion: v.optional(version) })
)
export type InviteIntro = { headline?: string; note?: string }
export type IntroPreview = InviteIntro & {
  defaultHeadline: string
  defaultNote: string
  profileVersion?: number
  childrenVersion?: number
}
const hash = v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/))
export const invitationSchema = v.pipe(
  v.strictObject({
    ...recordFields,
    intro,
    inviteId: id,
    caregiverId: id,
    refDigest: hash,
    expiresAt: version,
    state: v.picklist(['pending', 'accepted', 'cancelled', 'expired']),
    acceptedBy: v.optional(id),
    acceptedGeneration: v.optional(version)
  }),
  v.check((x) =>
    x.state === 'accepted'
      ? !!x.acceptedBy && !!x.acceptedGeneration
      : x.acceptedBy === undefined && x.acceptedGeneration === undefined
  )
)
export type Invitation = v.InferOutput<typeof invitationSchema>
export const inviteDigest = (digest: (value: unknown) => string, ref: string) =>
  digest(['family-invite-v2', ref])
const update = { operationId: id, expectedVersion: version }
const target = { ...update, familyId: id, caregiverId: id }
const ref = v.pipe(v.string(), v.regex(/^[a-f0-9]{48}$/))
const cardWrite = { ...update, inviteRef: ref }
const profile = {
  displayName: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(20))),
  avatar: v.optional(avatarSchema)
}
const decision = v.variant('kind', [
  v.strictObject({ kind: v.literal('reject') }),
  v.strictObject({ kind: v.literal('link'), caregiverId: id, caregiverVersion: version }),
  v.strictObject({ kind: v.literal('create'), label: nonBlank })
])
export const inviteInputs = {
  'invite.previewIntro': v.strictObject({ familyId: id }),
  'invite.createGeneral': v.strictObject({ ...update, familyId: id, intro }),
  'invite.open': v.strictObject({ inviteRef: ref }),
  'invite.join': v.strictObject({ ...cardWrite, ...profile }),
  'invite.apply': v.strictObject({ ...cardWrite, ...profile, requestedLabel: nonBlank }),
  'invite.withdraw': v.strictObject(cardWrite),
  'invite.manage': v.strictObject({ familyId: id, inviteId: v.optional(id) }),
  'invite.decide': v.strictObject({ ...update, familyId: id, inviteId: id, decision }),
  'invite.create': v.strictObject({ ...target, intro }),
  'invite.cancel': v.strictObject({ ...update, familyId: id, inviteId: id }),
  'invite.inspect': v.strictObject({ inviteRef: id }),
  'invite.accept': v.strictObject({
    ...update,
    inviteRef: id,
    displayName: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(20))
  }),
  'member.remove': v.strictObject(target)
}
export type InvitationCard = { inviteId: string; inviteRef: string; version: number }
export type InviteView = { state: 'pending'; version: number } | { state: 'accepted'; familyId: string }
type Args<K extends keyof typeof inviteInputs> = v.InferOutput<(typeof inviteInputs)[K]>
declare module './commands' {
  interface Commands {
    'invite.previewIntro': Command<{ familyId: string }, IntroPreview>
    'invite.createGeneral': Command<Args<'invite.createGeneral'>, InvitationCard & { expiresAt: number }>
    'invite.open': Command<Args<'invite.open'>, OpenedInvite>
    'invite.manage': Command<Args<'invite.manage'>, InviteManagement>
    'invite.join': Command<Args<'invite.join'>, AcceptedInvite>
    'invite.apply': Command<Args<'invite.apply'>, { state: 'reviewing'; version: number; expiresAt: number }>
    'invite.withdraw': Command<Args<'invite.withdraw'>, { state: 'withdrawn'; version: number }>
    'invite.decide': Command<
      Args<'invite.decide'>,
      { inviteId: string; state: 'accepted' | 'rejected'; version: number }
    >
    'invite.create': Command<Args<'invite.create'>, InvitationCard>
    'invite.cancel': Command<Args<'invite.cancel'>, Roster>
    'invite.inspect': Command<Args<'invite.inspect'>, InviteView>
    'invite.accept': Command<Args<'invite.accept'>, { familyId: string }>
    'member.remove': Command<Args<'member.remove'>, Roster>
  }
}

export type Application = { requestedLabel: string; displayName?: string; avatar?: string }
export type GeneralState =
  'pending' | 'reviewing' | 'accepted' | 'withdrawn' | 'cancelled' | 'rejected' | 'expired'
export type InviteSummary = {
  inviteId: string
  version: number
  expiresAt: number
  mode: 'targeted' | 'general'
  state: 'pending' | 'reviewing'
  caregiverId?: string
}
export type InviteManagement = {
  items: InviteSummary[]
  reviewing: number
  detail?: {
    state: GeneralState
    version: number
    expiresAt?: number
    appliedAt?: number
  } & Partial<Application>
}
export type AcceptedInvite = { state: 'accepted'; familyId: string }
export type OpenedInvite =
  | AcceptedInvite
  | { state: 'ended' }
  | ({ state: 'reviewing'; version: number; expiresAt: number } & Application)
  | ({ state: 'pending'; version: number; expiresAt: number; intro?: InviteIntro } & (
      { mode: 'general' } | { mode: 'targeted'; targetLabel: string }
    ))
