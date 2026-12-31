import type { Membership, Offer, Card } from '@orange/contracts'
import type { Request } from './request'
import { summary } from './request'
import { changed } from './guards'

export type Response = Offer & {
  requestId: string
  actorId: string
  displayAlias: string
  state: 'offered' | 'withdrawn' | 'declined' | 'rejected' | 'accepted'
  respondedAt: number
  respondentRole: 'external' | 'member'
  membershipGeneration?: number
}
export function snapshot(list: Membership[], r: Request, actor: string) {
  const m = list.find((m) => m.familyId === r.familyId && m.actorId === actor)
  return {
    respondentRole: m?.state === 'active' ? ('member' as const) : ('external' as const),
    membershipGeneration: m?.membershipGeneration
  }
}
export function matches(list: Membership[], r: Request, p: Response) {
  const live = snapshot(list, r, p.actorId)
  return (
    p.requestId === r.requestId &&
    p.respondentRole === live.respondentRole &&
    p.membershipGeneration === live.membershipGeneration
  )
}
export const mine = (rows: Response[], r: Request, actor: string) =>
  rows.find((p) => p.requestId === r.requestId && p.actorId === actor)
export function validOffers(list: Membership[], rows: Response[], r: Request) {
  const all = rows.filter((p) => p.requestId === r.requestId && p.state === 'offered')
  const valid = all.filter((p) => matches(list, r, p))
  return { valid, changed: valid.length !== all.length }
}
export const offer = ({ responseId, version, matchCode }: Response): Offer => ({
  responseId,
  version,
  matchCode
})
export function answer(
  list: Membership[],
  rows: Response[],
  r: Request,
  actorId: string,
  now: number,
  alias: string,
  willing: boolean,
  newId: () => string
) {
  const old = mine(rows, r, actorId)
  const state = willing ? 'offered' : 'declined'
  if (old && matches(list, r, old)) {
    if (old.state === state) return
    if (old.state === 'rejected') return changed()
  }
  const used = new Set(rows.filter((p) => p.requestId === r.requestId).map((p) => p.matchCode))
  let matchCode = String(Math.floor(Math.random() * 900000) + 100000)
  while (used.has(matchCode)) matchCode = String((Number(matchCode) + 1) % 1000000).padStart(6, '0')
  const p: Response = {
    ...snapshot(list, r, actorId),
    requestId: r.requestId,
    actorId,
    responseId: old?.responseId ?? newId(),
    state,
    displayAlias: alias || '收卡人',
    matchCode,
    respondedAt: now,
    version: (old?.version ?? 0) + 1
  }
  if (old) Object.assign(old, p)
  else rows.push(p)
}
export function publicCard(r: Request, p?: Response): Card {
  if (p?.state === 'offered') return { ...summary(r), mine: offer(p), actions: ['withdraw'] }
  if (p?.state === 'rejected') return { ...summary(r), actions: [] }
  if (p?.state === 'declined') return { ...summary(r), declined: true, actions: ['offer'] }
  return { ...summary(r), actions: ['offer', 'decline'] }
}
