import { introFor } from '../roster/profile'
import {
  CommandError,
  requireVersion,
  type Invitation,
  type GeneralState,
  type Input,
  type Membership,
  type Roster,
  type InviteManagement,
  type OpenedInvite,
  type Application
} from '@orange/contracts'

export const day = 86400000
export type GeneralInvite = {
  intro?: Invitation['intro']
  kind: 'generalInvite'
  id: string
  issuerId: string
  familyId: string
  inviteId: string
  refDigest: string
  version: number
  expiresAt: number
  state: GeneralState
  updatedAt: number
  due?: number
  applicantId?: string
  appliedAt?: number
  endedFor?: string
  acceptedBy?: string
  acceptedGeneration?: number
  caregiverId?: string
} & Partial<Application>
export type Index = Pick<
  GeneralInvite,
  'inviteId' | 'refDigest' | 'expiresAt' | 'state' | 'version' | 'applicantId'
>
export type Household = {
  profile?: import('@orange/contracts').FamilyProfile
  childrenVersion?: number
  familyId: string
  roster: Roster
  members: Membership[]
  pending?: Invitation[]
  generalInvites?: Index[]
}
export type Card = Invitation | GeneralInvite
export function valid(value: unknown, code: CommandError['code'] = 'LINK_UNAVAILABLE'): asserts value {
  if (!value) throw new CommandError(code)
}
export function active(i: Index, now: number) {
  return (i.state === 'pending' || i.state === 'reviewing') && now < i.expiresAt
}
export function updateIndex(h: Household, i: GeneralInvite, now: number) {
  const rows = (h.generalInvites ??= []).filter((j) => active(j, now) && j.inviteId !== i.inviteId)
  const { inviteId, refDigest, version, state, expiresAt, applicantId } = i
  if (active(i, now)) rows.push({ inviteId, refDigest, version, state, expiresAt, applicantId })
  h.generalInvites = rows
}
export function general(
  id: string,
  h: Household,
  issuerId: string,
  inviteId: string,
  refDigest: string,
  now: number
): GeneralInvite {
  const i: GeneralInvite = {
    id,
    kind: 'generalInvite',
    familyId: h.familyId,
    issuerId,
    inviteId,
    refDigest,
    state: 'pending',
    version: 1,
    updatedAt: now,
    due: now + day,
    expiresAt: now + day
  }
  updateIndex(h, i, now)
  return i
}
function application(i: GeneralInvite): Application {
  valid(i.state === 'reviewing' && i.requestedLabel)
  return {
    requestedLabel: i.requestedLabel,
    ...(i.displayName ? { displayName: i.displayName } : {}),
    ...(i.avatar ? { avatar: i.avatar } : {})
  }
}
export function manage(h: Household, now: number, id?: string, doc?: GeneralInvite): InviteManagement {
  const items: InviteManagement['items'] = []
  for (const i of [...(h.pending ?? []), ...(h.generalInvites ?? [])]) {
    if (!active(i, now) || (id && id !== i.inviteId)) continue
    const { inviteId, version, expiresAt } = i
    items.push({
      inviteId,
      version,
      expiresAt,
      state: i.state === 'reviewing' ? 'reviewing' : 'pending',
      ...('caregiverId' in i ? { mode: 'targeted', caregiverId: i.caregiverId } : { mode: 'general' })
    })
  }
  items.sort((a, b) => a.expiresAt - b.expiresAt)
  const result: InviteManagement = { items, reviewing: items.filter((i) => i.state === 'reviewing').length }
  if (id) {
    if (doc) {
      valid(doc.familyId === h.familyId && doc.inviteId === id, 'FORBIDDEN')
      const { state, version, expiresAt, appliedAt } = doc
      if (active(doc, now)) {
        valid(items.length && items[0].version === version)
        result.detail = {
          state,
          version,
          expiresAt,
          ...(state === 'reviewing' ? { ...application(doc), appliedAt } : {})
        }
      } else {
        valid(!doc.due || now < doc.due || state === 'reviewing' || state === 'pending')
        result.detail = { state: state === 'reviewing' || state === 'pending' ? 'expired' : state, version }
      }
    } else {
      valid(items[0])
      const { state, version, expiresAt } = items[0]
      result.detail = { state, version, expiresAt }
    }
  }
  return result
}
function available(h: Household, actor: string, now: number, except?: string) {
  valid(!h.members.some((m) => m.actorId === actor && m.familyId === h.familyId && m.state === 'active'))
  valid(!h.generalInvites?.some((i) => i.applicantId === actor && active(i, now) && i.inviteId !== except))
}
export function openCard(h: Household, i: Card, actor: string, now: number): OpenedInvite {
  valid(i.familyId === h.familyId)
  if (i.state === 'accepted') {
    valid(
      i.acceptedBy === actor &&
        h.members.some(
          (m) =>
            m.actorId === actor &&
            m.familyId === h.familyId &&
            m.state === 'active' &&
            m.membershipGeneration === i.acceptedGeneration &&
            m.caregiverId === i.caregiverId
        ) &&
        h.roster.caregivers.some((c) => c.caregiverId === i.caregiverId && c.memberRef === actor)
    )
    return { state: 'accepted', familyId: i.familyId }
  }
  if (!active(i, now)) {
    valid(
      'kind' in i &&
        (i.applicantId === actor || i.endedFor === actor) &&
        now < (i.state === 'reviewing' ? i.expiresAt + day : (i.due ?? 0))
    )
    return { state: 'ended' }
  }
  const { version, expiresAt } = i
  valid(
    ('kind' in i ? h.generalInvites : h.pending)?.some(
      (p) =>
        p.inviteId === i.inviteId &&
        p.refDigest === i.refDigest &&
        p.version === version &&
        p.state === i.state &&
        active(p, now)
    )
  )
  available(h, actor, now, i.inviteId)
  if ('kind' in i) {
    if (i.state === 'reviewing') {
      valid(i.applicantId === actor)
      return { state: 'reviewing', version, expiresAt, ...application(i) }
    }
    return { state: 'pending', mode: 'general', version, expiresAt, ...introFor(h, i.intro) }
  }
  const c = h.roster.caregivers.find((c) => c.caregiverId === i.caregiverId)
  valid(c && !c.memberRef)
  return {
    state: 'pending',
    mode: 'targeted',
    targetLabel: c.label,
    version,
    expiresAt,
    ...introFor(h, i.intro)
  }
}
export function closeGeneral(
  h: Household,
  i: GeneralInvite,
  state: 'rejected' | 'cancelled' | 'withdrawn' | 'expired' | 'accepted',
  now: number
) {
  if (state !== 'accepted') {
    i.endedFor = i.applicantId
    i.due = (state === 'expired' ? i.expiresAt : now) + day
  } else delete i.due
  delete i.requestedLabel
  delete i.displayName
  delete i.avatar
  delete i.appliedAt
  delete i.applicantId
  i.state = state
  i.version++
  i.updatedAt = now
  updateIndex(h, i, now)
}
export function join(
  h: Household,
  i: Card,
  actorId: string,
  caregiverId: string,
  profile: { displayName?: string; avatar?: string },
  now: number
) {
  available(h, actorId, now, i.inviteId)
  const c = h.roster.caregivers.find((c) => c.caregiverId === caregiverId)
  valid(c && !c.memberRef && !h.roster.caregivers.some((p) => p.memberRef === actorId))
  const m = h.members.find((m) => m.actorId === actorId && m.familyId === h.familyId)
  const updatedAt = new Date(now).toISOString()
  const joined: Membership = {
    familyId: h.familyId,
    actorId,
    caregiverId,
    role: 'member',
    state: 'active',
    updatedAt,
    version: (m?.version ?? 0) + 1,
    membershipGeneration: (m?.membershipGeneration ?? 0) + 1
  }
  if (m) Object.assign(m, joined)
  else h.members.push(joined)
  if (profile.avatar) c.avatar = profile.avatar
  if (profile.displayName) c.displayName = profile.displayName
  Object.assign(c, { memberRef: actorId, updatedAt, version: c.version + 1 })
  Object.assign(i, { acceptedBy: actorId, acceptedGeneration: joined.membershipGeneration, caregiverId })
  if ('kind' in i) closeGeneral(h, i, 'accepted', now)
  else {
    h.pending = h.pending?.filter((p) => p.inviteId !== i.inviteId)
    i.state = 'accepted'
    i.version++
    i.updatedAt = updatedAt
  }
  return joined
}
export function decide(
  h: Household,
  i: GeneralInvite,
  x: Input<'invite.decide'>,
  now: number,
  newId: () => string
) {
  valid(
    i.familyId === h.familyId &&
      i.inviteId === x.inviteId &&
      i.state === 'reviewing' &&
      active(i, now) &&
      i.applicantId
  )
  requireVersion(i.version, x.expectedVersion)
  valid(
    h.generalInvites?.some(
      (p) =>
        p.inviteId === i.inviteId &&
        p.applicantId === i.applicantId &&
        p.version === i.version &&
        active(p, now)
    )
  )
  const d = x.decision
  if (d.kind === 'reject') {
    closeGeneral(h, i, 'rejected', now)
    return
  }
  const people = h.roster.caregivers
  let id: string
  if (d.kind === 'create') {
    valid(!people.some((p) => p.label === d.label), 'REVIEW_REQUIRED')
    id = newId()
    people.push({
      caregiverId: id,
      label: d.label,
      version: 0,
      updatedAt: new Date(now).toISOString(),
      familyId: h.familyId
    })
  } else {
    const c = people.find((p) => p.caregiverId === d.caregiverId)
    valid(
      c &&
        !c.memberRef &&
        c.label === i.requestedLabel &&
        !h.pending?.some((p) => p.caregiverId === d.caregiverId && active(p, now)),
      'REVIEW_REQUIRED'
    )
    requireVersion(c.version, d.caregiverVersion)
    id = c.caregiverId
  }
  return join(h, i, i.applicantId, id, i, now)
}
export function applyFor(
  h: Household,
  i: GeneralInvite,
  actor: string,
  x: Input<'invite.apply'>,
  now: number
) {
  valid(openCard(h, i, actor, now).state === 'pending')
  requireVersion(i.version, x.expectedVersion)
  Object.assign(i, {
    requestedLabel: x.requestedLabel,
    displayName: x.displayName || undefined,
    avatar: x.avatar,
    applicantId: actor,
    appliedAt: now,
    updatedAt: now,
    state: 'reviewing',
    version: i.version + 1
  })
  updateIndex(h, i, now)
}
