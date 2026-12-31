import {
  appliedFact,
  CommandError,
  type Bus,
  type Session,
  type Patch,
  type ReviewItem
} from '@orange/contracts'
import { newId } from '../write'
import type { ChatCard } from './card'
export function patchesFor(c: ChatCard): Patch[] {
  return (c.proposal?.changes ?? []).map(({ itemId, field, after }) => {
    if (field !== 'date' && field !== 'time' && field !== 'place' && field !== 'item' && field !== 'title')
      throw new CommandError('INVALID_INPUT')
    return { itemId, field, after }
  })
}
export async function correctList(
  bus: Bus,
  session: Session,
  c: ChatCard,
  current: () => boolean,
  operationId: string
) {
  const { familyId } = session
  const { sourceId, revision } = c.bindings
  if (!current() || !sourceId || !revision) throw new CommandError('FORBIDDEN')
  const base = await bus.call('source.read', { familyId, sourceId })
  if (!current() || base.revision !== revision) throw new CommandError('STALE_VERSION')
  const reviewedItems: ReviewItem[] = [...base.reviewedItems]
  for (const p of patchesFor(c)) {
    const i = reviewedItems.findIndex((r) => r.itemId === p.itemId && r.scope === 'public')
    if (p.field === 'item' && !p.itemId) {
      const roots = reviewedItems.filter((r) => r.kind === 'meeting' && r.scope === 'public')
      if (roots.length !== 1) throw new CommandError('REVIEW_REQUIRED')
      reviewedItems.push({
        itemId: newId(),
        scope: 'public',
        title: p.after,
        kind: 'item',
        date: roots[0].date
      })
    } else if (i === -1) throw new CommandError('REVIEW_REQUIRED')
    else if (p.field === 'item' && p.after === '删除') reviewedItems.splice(i, 1)
    else reviewedItems[i] = { ...reviewedItems[i], [p.field]: p.after }
  }
  const result = await bus.call('source.save', {
    familyId,
    operationId,
    revision,
    sourceId,
    title: base.title,
    reviewedItems
  })
  if (!current()) throw new CommandError('FORBIDDEN')
  return result
}

export function applyReviewed<T extends { itemId: string }>(
  rows: T[],
  changes: import('@orange/contracts').Difference[],
  keep: string[]
) {
  const result = rows.flatMap((row) => {
    const change = changes.find((d) => d.key === 'group_' + row.itemId || d.key === 'check_' + row.itemId)
    if (!change || keep.includes(change.key) || change.completed) return [row]
    return change.after ? [{ ...row, ...appliedFact(change) }] : []
  })
  for (const d of changes)
    if (!d.before && d.after && d.key.startsWith('check_') && !keep.includes(d.key)) {
      const itemId = d.key.slice(6)
      if (!result.some((r) => r.itemId === itemId))
        result.push({
          ...d.after,
          itemId,
          scope: 'home',
          origin: 'manual',
          manualFields: ['title'],
          fieldRev: {}
        } as unknown as T)
    }
  return result
}
