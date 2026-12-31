import { CommandError, selectFamily, type Membership, type Task } from '@orange/contracts'

export function deny(): never {
  throw new CommandError('FORBIDDEN')
}
export function unavailable(): never {
  throw new CommandError('LINK_UNAVAILABLE')
}
export function changed(): never {
  throw new CommandError('REQUEST_CHANGED')
}
export const active = (now: number, until: number) => now < until
export function member(list: Membership[], family: string, actor: string, generation?: number) {
  const m = selectFamily(actor, family, list)
  if (generation !== undefined && generation !== m.membershipGeneration) deny()
  return m
}
export function original(tasks: Task[], target: { familyId: string; taskId: string }) {
  return tasks.find((t) => t.familyId === target.familyId && t.taskId === target.taskId) ?? deny()
}
type Creator = { creatorMemberId: string; creatorGeneration: number; priorCaregiverId?: string }
export function manages(m: Membership, r: Creator) {
  return (
    m.state === 'active' &&
    (m.role === 'owner' ||
      (m.actorId === r.creatorMemberId && m.membershipGeneration === r.creatorGeneration))
  )
}
export function allowed(m: Membership, r: Creator, participated: boolean) {
  return (
    !participated &&
    m.state === 'active' &&
    (manages(m, r) || (!!m.caregiverId && m.caregiverId === r.priorCaregiverId))
  )
}
