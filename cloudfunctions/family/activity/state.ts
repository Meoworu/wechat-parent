import type { ActivityOpen, MyResponse, PublicFields } from '@orange/contracts'
export type Counts = {
  confirmed: number
  adults: number
  children: number
  pending: number
  declined: number
}
export type Activity = {
  kind: 'activity'
  activityId: string
  ownerId: string
  organizerTarget: string
  organizerTaskId: string
  generation: number
  detail: PublicFields
  version: number
  arrangementRevision: number
  revision: number
  counts: Counts
  nextOrdinal: number
  cancelledAt?: number
  updatedAt: number
}
export type Response = Omit<MyResponse, 'pending'> & {
  kind: 'response'
  activityId: string
  actorId: string
  ordinal: number
  updatedAt: number
  generation: number
}
export const meeting = (d: PublicFields) => Date.parse(d.date + 'T' + d.time + ':00+08:00')
export function projectActivity(
  a: Activity,
  r: Response | undefined,
  actor: string,
  now: number
): ActivityOpen {
  const { activityId, version, arrangementRevision, detail, counts } = a
  const status = a.cancelledAt ? 'cancelled' : meeting(detail) > now ? 'open' : 'closed'
  const allowedActions: string[] = []
  if (status === 'open') allowedActions.push('share', 'reply')
  if (a.ownerId === actor) {
    allowedActions.push('summary')
    if (status === 'open') allowedActions.push('change', 'cancel')
  }
  let myResponse: MyResponse | undefined
  if (r && r.activityId === activityId && r.actorId === actor) {
    const { choice, adults, children, responseVersion, alias, confirmed } = r
    const pending = choice === 'yes' && r.arrangementRevision !== arrangementRevision
    myResponse = {
      choice,
      adults,
      children,
      responseVersion,
      alias,
      confirmed:
        choice === 'yes' && confirmed
          ? { date: confirmed.date, time: confirmed.time, place: confirmed.place }
          : undefined,
      pending,
      arrangementRevision: r.arrangementRevision
    }
    if (status === 'open' && choice === 'yes' && !pending) allowedActions.push('join')
  }
  return {
    activityId,
    version,
    arrangementRevision,
    detail,
    status,
    total: status === 'cancelled' ? null : counts.adults + counts.children,
    myResponse,
    allowedActions
  }
}
