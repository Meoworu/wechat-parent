import { first } from './agent'
import {
  activityGroups,
  preparationIndex,
  requirementChecks,
  suggestionCheck,
  retained,
  CommandError,
  copyKey,
  copySchema,
  parse,
  pending,
  publicList,
  taskSchema,
  type ClaimPlan,
  type Fact,
  type Handlers,
  type TaskExtensions
} from '@orange/contracts'
import type { Database, Store } from './store'
import type { Runtime } from './runtime'
import { newId } from '../write'

export const identities = [
  { id: 'mock-owner', label: 'A 家 · 家长' },
  { id: 'mock-grandma', label: 'A 家 · 奶奶' },
  { id: 'mock-b', label: 'B 家 · 家长' },
  { id: 'mock-c', label: 'C 家 · 家长' },
  { id: 'mock-b-member', label: 'B 家 · 家人' }
] as const

function active(db: Database, ref: string) {
  const card = db.cards.find((c) => c.ref === ref && c.state === 'active')
  if (!card) throw new CommandError('LINK_UNAVAILABLE')
  return card
}

export function openCard(store: Store, runtime: Runtime): Handlers['class.open'] {
  return (x) =>
    runtime.run(() => {
      const card = active(store.data, x.classRef)
      const { familyId } = runtime.session()
      const claimed = store.data.copies.some(
        (c) => c.familyId === familyId && c.sourceId === card.sourceId && c.state === 'ready'
      )
      return { claimed, list: parse(publicList, { title: card.title, items: card.publicItems }) }
    })
}

export function claimCard(
  db: Database,
  runtime: Runtime,
  extensions: TaskExtensions,
  familyId: string,
  ref: string,
  plans?: ClaimPlan[]
) {
  const card = active(db, ref)
  return materialize(
    db,
    runtime,
    extensions,
    familyId,
    card.sourceId,
    card.sourceRevision,
    card.title,
    card.publicItems,
    card.snapshotId,
    plans,
    !!card.disclosureVersion
  )
}

export function materialize(
  db: Database,
  runtime: Runtime,
  extensions: TaskExtensions,
  familyId: string,
  sourceId: string,
  sourceRevision: number,
  activityTitle: string,
  items: (Fact & { itemId?: string; scope?: 'home' | 'public' })[],
  snapshotId?: string,
  plans: ClaimPlan[] = [],
  batch = false
) {
  const found = db.copies.find((c) => copyKey(c.familyId, c.sourceId) === copyKey(familyId, sourceId))
  if (found && (!batch || found.state === 'ready'))
    return { copyId: found.copyId, state: found.state, alreadyClaimed: true }
  const groups = activityGroups(activityTitle, items)
  const activityIndex = preparationIndex(items, groups)
  const byIndex = new Map(plans.map((p) => [p.index, p]))
  if (byIndex.size !== plans.length || plans.some((p) => !groups.some((g) => g.index === p.index)))
    throw new CommandError('INVALID_INPUT')
  if (plans.some((p) => p.childId && !db.rosters[familyId].children.some((c) => c.childId === p.childId)))
    throw new CommandError('FORBIDDEN')
  const copyId = found?.copyId ?? newId()
  const from = found?.cursor ?? 0,
    end = batch ? Math.min(items.length, from + 4) : items.length
  const updatedAt = runtime.now().toISOString()
  const copy = parse(copySchema, {
    familyId,
    copyId,
    sourceId,
    snapshotId,
    sourceRevision,
    version: 1,
    updatedAt,
    itemCount: items.length,
    cursor: end,
    state: end === items.length ? 'ready' : 'creating'
  })
  const start = (db.tasks[db.tasks.length - 1]?.order ?? -1) + 1
  const prep = !snapshotId
    ? db.sources.find((s) => s.homeFamilyId === familyId && s.sourceId === sourceId)?.preparation
    : undefined
  groups.forEach((group, order) => {
    const { index: i, title } = group
    if (i < from || i >= end) return
    const { itemId, kind, date, time, place } = items[i]
    const checklist = requirementChecks(items, group)
    if (i === activityIndex) checklist.push(...(prep?.decisions ?? []).filter(retained).map(suggestionCheck))
    const taskId = newId()
    const localItemId = itemId ?? 'row-' + i
    db.tasks.push(
      first(
        db,
        runtime,
        parse(taskSchema, {
          familyId,
          copyId,
          taskId,
          localItemId,
          sourceItemId: localItemId,
          checklist: checklist.length ? checklist : undefined,
          childId: byIndex.get(i)?.childId ?? (i === activityIndex ? prep?.childId : undefined),
          homeSchedule: byIndex.get(i)?.homeSchedule,
          sourceFacts: {
            kind,
            date,
            time,
            place,
            privateNote: items[i].scope === 'home',
            pending: pending(items[i]) || undefined
          },
          title,
          updatedAt,
          order: start + order,
          done: false,
          doneVersion: 0,
          version: 1
        }),
        extensions
      )
    )
  })
  if (found) Object.assign(found, copy)
  else db.copies.push({ ...copy, preparation: prep })
  return { copyId, state: copy.state, alreadyClaimed: !!found }
}
