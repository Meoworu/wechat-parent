import { CommandError } from '@orange/contracts'
interface Person {
  familyId: string
  caregiverId: string
}
export interface Absence extends Person {
  startAt: number
  endAt: number
  version: number
}
export interface Busy extends Person {
  interval: [number, number]
}
export function unavailable(self: Person, startAt: number, endAt: number, version: number): Absence {
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || startAt >= endAt)
    throw new CommandError('INVALID_INPUT')
  return { familyId: self.familyId, caregiverId: self.caregiverId, startAt, endAt, version }
}
export function available(
  person: Person,
  caregivers: string[],
  window: [number, number] | undefined,
  absences: Absence[],
  busy: Busy[]
) {
  const matches = (p: Person) => p.familyId === person.familyId && p.caregiverId === person.caregiverId
  const overlaps = (start: number, end: number) => !window || (start < window[1] && end > window[0])
  return (
    caregivers.includes(person.caregiverId) &&
    !absences.some((p) => matches(p) && overlaps(p.startAt, p.endAt)) &&
    !busy.some((p) => matches(p) && overlaps(...p.interval))
  )
}
