import { activityGroups, preparationIndex, type ClaimPlan, type Hint } from '@orange/contracts'
import type { ChatCard } from './card'
export function groups(c: ChatCard) {
  return activityGroups(c.title, c.rows).map((g) => ({ ...g, groupKey: c.rows[g.index].itemId }))
}
export function plansOf(c: ChatCard): ClaimPlan[] {
  return groups(c).flatMap(({ index, groupKey }) =>
    c.plans[groupKey] ? [{ ...c.plans[groupKey], index }] : []
  )
}
export function activityPlan(c: ChatCard) {
  const index = preparationIndex(c.rows, groups(c))
  return index === undefined ? undefined : plansOf(c).find((p) => p.index === index)
}
export function withPlans(c: ChatCard, plans: ClaimPlan[]): ChatCard {
  const next = {
    ...c,
    plans: Object.fromEntries(plans.map(({ index, ...plan }) => [c.rows[index].itemId, plan])),
    editRev: c.editRev + 1
  }
  const child = activityPlan(next)?.childId
  if (child !== (activityPlan(c)?.childId ?? c.preparation?.childId)) next.preparation = undefined
  return next
}
export function hintsOf(c: ChatCard): Hint[] {
  return c.hints.flatMap(({ itemId, ...hint }) => {
    const index = c.rows.findIndex((r) => r.itemId === itemId && !r.manualFields.includes('title'))
    return index === -1 ? [] : [{ ...hint, index }]
  })
}
