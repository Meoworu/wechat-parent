import { first, evidence } from '../agent/assignment'
import {
  linesOf,
  activityGroups,
  preparationIndex,
  requirementChecks,
  suggestionCheck,
  retained,
  type ActivityGroup,
  privateRows,
  privateId,
  type Preparation,
  type Notice,
  pending,
  requireVersion,
  parse,
  taskSchema,
  type ClaimPlan,
  type Fact,
  type Handlers,
  type FamilyCopy
} from '@orange/contracts'
import { key, ensure, member, type Context, type Home, type Tx } from '../core/cloudbase'
import { taskIdFor, type Row } from '../tasks/commands'
import { owned } from '../sources/commands'
import { claimCard } from './claim'

type Item = Fact & { itemId?: string; scope?: 'home' | 'public' }
export type Seed = {
  title: string
  sourceId: string
  sourceRevision: number
  intent?: ClaimIntent
  lines?: import('../sources/commands').Card['lines']
  snapshotId?: string
  items: Item[]
  notice?: Notice
  preparation?: Preparation
}
export type ClaimIntent = {
  actorId: string
  generation: number
  operationId: string
  alias?: string
  disclosureVersion: 1
}
export type Copy = FamilyCopy & {
  cancelled?: boolean
  followDecisions?: import('@orange/contracts').Suggestion[]
  trip?: import('@orange/contracts').Trip
  intent?: ClaimIntent
  lines?: import('../sources/commands').Card['lines']
  appliedRevision?: number
  appliedSnapshotId?: string
  groups?: ActivityGroup[]
  activityIndex?: number
  notice?: Notice
  childId?: string
  preparation?: Preparation
  applying?: { operationId: string; actor: string; generation: number }
  operationId?: string
  generation?: number
  start: number
  items?: Item[]
  plans?: ClaimPlan[]
  author?: string
}
export const copyKey = (family: string, source: string) => key('copy', family, source)
export async function materialize(
  ctx: Context,
  tx: Tx,
  h: Home,
  seed: Seed,
  plans?: ClaimPlan[],
  operationId?: string
) {
  const { familyId } = h,
    id = copyKey(familyId, seed.sourceId),
    updatedAt = new Date(ctx.now()).toISOString()
  const old = await tx.get<Copy>(id)
  const value = (c: Copy) => ({ copyId: id, state: c.state, alreadyClaimed: !!old })
  if (old?.state === 'ready') return { value: value(old), id }
  // 旧版半成品继续按原游标写入。新副本冻结分组和原始下标，不重算已有安排。
  const facts = seed.items.filter((i) => !i.itemId?.startsWith('prep_'))
  const groups = activityGroups(seed.title, facts)
  const activityIndex = preparationIndex(facts, groups)
  if (!old && plans) {
    ensure(
      new Set(plans.map((p) => p.index)).size === plans.length &&
        plans.every((p) => groups.some((g) => g.index === p.index)),
      'INVALID_INPUT'
    )
    ensure(plans.every((p) => !p.childId || h.roster.children.some((c) => c.childId === p.childId)))
  }
  const copy: Copy = old ?? {
    familyId,
    copyId: id,
    ...seed,
    groups,
    activityIndex,
    childId: plans?.find((p) => p.index === activityIndex)?.childId ?? seed.preparation?.childId,
    plans,
    updatedAt,
    version: 0,
    start: h.order,
    cursor: 0,
    itemCount: seed.items.length,
    state: 'creating',
    operationId,
    generation: seed.snapshotId ? undefined : member(h, ctx.actorId).membershipGeneration,
    author: seed.snapshotId ? undefined : ctx.actorId
  }
  if (!old) h.order += copy.itemCount
  const end = Math.min(copy.cursor + 4, copy.itemCount)
  for (; copy.cursor < end; copy.cursor++) {
    const i = copy.cursor,
      item = copy.items![i],
      plan = copy.plans?.find((p) => p.index === i)
    const group = copy.groups?.find((g) => g.index === i)
    if (copy.groups && !group) continue
    const localItemId = item.itemId ?? 'row-' + i,
      taskId = taskIdFor(familyId, localItemId, id)
    const suggestion = copy.preparation?.decisions.find((d) => privateId(d) === localItemId)
    if (suggestion) suggestion.taskId = taskId
    const checklist = group ? requirementChecks(copy.items!, group) : []
    if (i === copy.activityIndex)
      for (const d of copy.preparation?.decisions ?? []) {
        if (retained(d)) {
          d.taskId = taskId
          checklist.push(suggestionCheck(d))
        }
      }
    const childId = h.roster.children.find(
      (c) =>
        c.childId ===
        (suggestion?.actionKey
          ? copy.preparation?.childId
          : (plan?.childId ?? (i === copy.activityIndex ? copy.childId : undefined)))
    )?.childId
    const { kind, date, time, place, title } = item
    const task = parse(taskSchema, {
      familyId,
      taskId,
      copyId: id,
      localItemId,
      sourceItemId: localItemId,
      childId,
      homeSchedule: plan?.homeSchedule,
      title: group?.title ?? title,
      checklist: checklist.length ? checklist : undefined,
      updatedAt,
      version: 1,
      done: false,
      doneVersion: 0,
      order: copy.start + (group ? copy.groups!.indexOf(group) : i),
      sourceFacts: {
        kind,
        date,
        time,
        place,
        phase: suggestion?.phase,
        privateNote: item.scope === 'home',
        pending: pending(item) || undefined
      }
    })
    first(ctx, tx, h, task)
    const row: Row = {
      barrier: h.agent?.barrier,
      kind: 'task',
      familyId,
      task,
      source: copy.sourceId,
      author: copy.author,
      generation: copy.generation
    }
    if (task.assignmentState === 'proposed') await evidence(tx, h, row, ctx.now(), 'task.create')
    await tx.put(taskId, row)
  }
  copy.version++
  copy.updatedAt = updatedAt
  h.creating = (h.creating ?? []).filter((k) => k !== id)
  if (end === copy.itemCount) {
    copy.state = 'ready'
    if (!copy.snapshotId && !copy.lines) copy.lines = linesOf(seed.title, facts)
    for (const l of copy.lines ?? []) {
      const g = copy.lines!.find((r) => r.role === 'group' && r.groupKey === l.groupKey)!
      l.taskId = taskIdFor(familyId, copy.snapshotId ? 'row-' + g.index : g.groupKey, id)
      if (l.role === 'check') l.checkItemId = copy.snapshotId ? 'row-' + l.index : l.stableLineKey
    }
    if (copy.snapshotId && copy.intent) {
      const { finishClaim } = await import('./feedback')
      await finishClaim(ctx, tx, h, copy)
      delete copy.intent
    }
    if (copy.snapshotId) (h.offers ??= []).push(copy.copyId)
    delete copy.groups
    delete copy.items
    delete copy.plans
    delete copy.operationId
  } else h.creating.push(id)
  if (old) await tx.put(id, copy)
  else await tx.insert(id, copy)
  return { value: value(copy), id, changed: true }
}
export function copies(ctx: Context): Partial<Handlers> {
  return {
    'checklist.claim': (x) =>
      ctx.write('checklist.claim', x, async (tx, h, previous) => {
        if ('classRef' in x) return claimCard(ctx, tx, h, x)
        const s = await owned(tx, h, ctx.actorId, x.sourceId)
        // 同号续建只读取副本内冻结的行，首次领取才检查当前来源版本。
        if (!previous) requireVersion(s.revision, x.expectedVersion)
        else
          ensure(previous.resultId === copyKey(h.familyId, s.sourceId) && (await tx.get(previous.resultId)))
        return materialize(
          ctx,
          tx,
          h,
          {
            title: s.title,
            sourceId: s.sourceId,
            sourceRevision: s.revision,
            items: [...s.reviewedItems, ...privateRows(s.preparation)],
            preparation: s.preparation && {
              ...s.preparation,
              anchor: copyKey(h.familyId, s.sourceId),
              state: 'active'
            }
          },
          x.plans,
          x.operationId
        )
      })
  }
}
