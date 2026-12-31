import {
  CommandError,
  requireVersion,
  type IdentityView,
  type Membership,
  type Roster,
  type Input
} from '@orange/contracts'

export function identityView(m: Membership, r: Roster, prompt?: 'new' | 'skipped'): IdentityView {
  const membershipVersion = m.version
  if (m.caregiverId && r.caregivers.some((c) => c.caregiverId === m.caregiverId && c.memberRef === m.actorId))
    return { membershipVersion, state: 'bound', caregiverId: m.caregiverId }
  return {
    membershipVersion,
    state: !m.caregiverId && m.role === 'owner' && prompt === 'new' ? 'prompt' : 'skipped'
  }
}
export function skipIdentity(m: Membership, version: number, now: number) {
  if (m.role !== 'owner' || m.caregiverId) throw new CommandError('FORBIDDEN')
  requireVersion(m.version, version)
  m.version++
  m.updatedAt = new Date(now).toISOString()
}
export function createSelf(
  m: Membership,
  r: Roster,
  x: Input<'caregiver.createSelf'>,
  id: string,
  now: number
) {
  if (m.role !== 'owner' || m.caregiverId || r.caregivers.some((c) => c.memberRef === m.actorId))
    throw new CommandError('FORBIDDEN')
  requireVersion(0, x.expectedVersion)
  if (r.caregivers.some((c) => c.label === x.label)) throw new CommandError('REVIEW_REQUIRED')
  m.caregiverId = id
  m.updatedAt = new Date(now).toISOString()
  m.version++
  r.caregivers.push({
    familyId: m.familyId,
    label: x.label,
    memberRef: m.actorId,
    caregiverId: id,
    version: 1,
    updatedAt: m.updatedAt
  })
  return id
}
