import type { Session } from '@orange/contracts'
export function familyName(
  session: Session,
  id: string,
  directory?: import('@orange/contracts').FamilySummary[]
) {
  if (!session.familyIds.includes(id)) return '请选择家庭'
  const row = directory?.find((d) => d.familyId === id)
  if (row?.name)
    return (
      row.name +
      (directory!.some(
        (d) => session.familyIds.includes(d.familyId) && d.familyId !== id && d.name === row.name
      )
        ? ' · ' + row.marker
        : '')
    )
  return /^[a-f0-9]{36}$/.test(id)
    ? session.familyIds[0] === id
      ? '我的家庭'
      : '家人邀请的家庭 ' + session.familyIds.indexOf(id)
    : id + ' 家'
}
type Person = { nickname: string } | { label: string }
export function personLabel(people: Person[], index: number) {
  const name = (p: Person) => ('nickname' in p ? p.nickname : p.label)
  const p = people[index]
  if (!p) return ''
  const label = name(p)
  const matches = people.filter((r) => name(r) === label)
  return matches.length > 1 ? label + ' · ' + (matches.indexOf(p) + 1) : label
}
export function planNames(children: { childId: string; nickname: string }[], plans: { childId?: string }[]) {
  const ids = new Set(plans.map((p) => p.childId))
  return children.flatMap((p, i) => (ids.has(p.childId) ? [personLabel(children, i)] : [])).join('、')
}
export function saveOwnProfile(
  bus: import('@orange/contracts').Bus,
  input: import('@orange/contracts').Input<'caregiver.profile'>,
  supportsProfile: boolean
) {
  if (supportsProfile) return bus.call('caregiver.profile', input)
  const { familyId, caregiverId, operationId, expectedVersion, avatar } = input
  return bus.call('caregiver.avatar', {
    familyId,
    caregiverId,
    operationId,
    expectedVersion,
    avatar: avatar ?? null
  })
}
