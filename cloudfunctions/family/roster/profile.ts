import {
  CommandError,
  requireVersion,
  type Caregiver,
  type Input,
  type FamilyProfile,
  type FamilySummary,
  type Roster,
  type IntroPreview,
  type InviteIntro
} from '@orange/contracts'

export function editProfile(
  before: FamilyProfile | undefined,
  x: Input<'family.saveProfile'>
): FamilyProfile {
  const p = { version: 0, ...before }
  requireVersion(p.version, x.expectedVersion)
  if (x.name !== undefined) {
    if (x.name) p.name = x.name
    else delete p.name
  }
  if (x.avatar !== undefined) {
    if (x.avatar) p.avatar = x.avatar
    else delete p.avatar
  }
  p.version++
  return p
}
export function editSelf(
  c: Caregiver | undefined,
  actor: string,
  x: Input<'caregiver.profile'>,
  now: number
) {
  if (!c || c.memberRef !== actor) throw new CommandError('FORBIDDEN')
  requireVersion(c.version, x.expectedVersion)
  if (x.displayName !== undefined) {
    if (x.displayName) c.displayName = x.displayName
    else delete c.displayName
  }
  if (x.avatar !== undefined) {
    if (x.avatar) c.avatar = x.avatar
    else delete c.avatar
  }
  c.updatedAt = new Date(now).toISOString()
  c.version++
}
export function protectPhoto(c: Caregiver | undefined, actor: string, avatar?: string | null) {
  if (c?.memberRef && c.memberRef !== actor && avatar !== undefined && c.avatar !== (avatar ?? undefined))
    throw new CommandError('FORBIDDEN')
}
export function summary(familyId: string, marker: number, p?: FamilyProfile): FamilySummary {
  return {
    familyId,
    marker,
    profileVersion: p?.version ?? 0,
    ...(p?.name ? { name: p.name } : {}),
    ...(p?.avatar ? { avatar: p.avatar } : {})
  }
}
type IntroHome = { roster: Roster; profile?: FamilyProfile; childrenVersion?: number }
export function childHeadline(r: Roster) {
  const names = r.children.filter((c) => c.state === 'active').map((c) => c.nickname)
  const combined = names.join('和')
  return (
    '一起照顾' +
    (!names.length
      ? '孩子'
      : names.length > 2 || new Set(names).size !== names.length || Array.from(combined).length > 8
        ? '孩子们'
        : combined)
  )
}
export function preview(h: IntroHome): IntroPreview {
  return {
    defaultHeadline: '一起照顾孩子',
    defaultNote: '小橘子家庭日程',
    ...(h.profile?.name ? { note: h.profile.name + ' · 家庭日程', profileVersion: h.profile.version } : {}),
    ...(h.roster.children.some((c) => c.state === 'active')
      ? { headline: childHeadline(h.roster), childrenVersion: h.childrenVersion ?? 0 }
      : {})
  }
}
export function introFor(
  h: IntroHome,
  selection: Input<'invite.create'>['intro'],
  strict = false
): { intro?: InviteIntro } {
  if (!selection) return {}
  const view = preview(h),
    intro: InviteIntro = {}
  if (selection.profileVersion !== undefined) {
    if (selection.profileVersion === view.profileVersion) intro.note = view.note
    else if (strict) throw new CommandError('STALE_VERSION')
  }
  if (selection.childrenVersion !== undefined) {
    if (selection.childrenVersion === view.childrenVersion) intro.headline = view.headline
    else if (strict) throw new CommandError('STALE_VERSION')
  }
  return Object.keys(intro).length ? { intro } : {}
}
