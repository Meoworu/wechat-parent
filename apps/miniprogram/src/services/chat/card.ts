import {
  activityGroups,
  CommandError,
  reviewFields,
  safeParse,
  type ClaimPlan,
  type Fact,
  type Hint,
  type PreparationDraft,
  type Proposal,
  type Review,
  type ReviewItem
} from '@orange/contracts'
import { newId } from '../write'
export type CardRow = ReviewItem & {
  origin: 'manual' | 'message'
  manualFields: string[]
  fieldRev: Record<string, number>
}
export type ChatCard = {
  cardId: string
  conversationId: string
  kind: Extract<Proposal, { op: 'create' }>['kind']
  title: string
  editRev: number
  typeOrigin: 'user' | 'inferred'
  rows: CardRow[]
  hints: (Omit<Hint, 'index'> & { itemId: string })[]
  preparation?: PreparationDraft
  plans: Record<string, Omit<ClaimPlan, 'index'>>
  tombstones: string[]
  issues: string[]
  bindings: {
    sourceId?: string
    revision?: number
    copyId?: string
    taskId?: string
    copyVersion?: number
    taskVersion?: number
    activityId?: string
    requestId?: string
  }
  proposal?: {
    expectedVersion: number
    scope: 'home' | 'draft'
    changes: { itemId: string; field: string; before: string; after: string }[]
  }
  originalCardId?: string
  childNames?: Record<string, string>
  changed?: string
  locked?: boolean
  draftRef?: string
  pendingSave?: boolean
  steps?: import('./actions').ActionStep[]
}
const fields = ['kind', 'title', 'place', 'time', 'date', 'candidates', 'scope'] as const
export function itemOf(r: ReviewItem): ReviewItem {
  const { itemId, scope, kind, title, place, time, date, candidates } = r
  return { itemId, scope, kind, title, place, time, date, candidates }
}
function row(fact: Fact, scope: ReviewItem['scope']): CardRow {
  return { ...itemOf({ ...fact, itemId: newId(), scope }), origin: 'message', manualFields: [], fieldRev: {} }
}
function requireDraft(ok: unknown): asserts ok {
  if (!ok) throw new CommandError('REVIEW_REQUIRED')
}
export function createCard(conversationId: string, p?: Proposal): ChatCard {
  if (p && p.op !== 'create') throw new CommandError('REVIEW_REQUIRED')
  const rows = p?.facts.map((f) => row(f, p.kind === 'list' ? 'public' : 'home')) ?? []
  const hints = (p?.hints ?? []).map(({ index, ...hint }) => ({ ...hint, itemId: rows[index].itemId }))
  return {
    conversationId,
    cardId: newId(),
    editRev: 0,
    title: p?.title ?? '我家待办',
    kind: p?.kind ?? 'home',
    typeOrigin: p ? 'inferred' : 'user',
    rows,
    hints,
    tombstones: [],
    plans: {},
    issues: [],
    bindings: {}
  }
}
export function reviewOf(c: ChatCard): Review {
  const title = c.title.trim()
  const r = safeParse(reviewFields.reviewedItems, c.rows.map(itemOf))
  requireDraft(
    title &&
      title.length <= 80 &&
      r.success &&
      r.output.length <= 30 &&
      r.output.every(
        (x) =>
          !x.itemId.startsWith('prep_') &&
          x.title.length <= 120 &&
          (x.place?.length ?? 0) <= 120 &&
          !x.candidates
      )
  )
  return { sourceId: '', revision: 0, title, reviewedItems: r.output, preparation: c.preparation }
}
export function editRow(c: ChatCard, value: ReviewItem, remove = false): ChatCard {
  requireDraft(!c.locked && !c.tombstones.includes(value.itemId) && !value.itemId.startsWith('prep_'))
  const old = c.rows.find((x) => x.itemId === value.itemId),
    editRev = c.editRev + 1
  const next = { ...c, proposal: undefined, editRev, rows: [...c.rows], changed: undefined }
  if (remove) {
    requireDraft(old)
    next.rows = c.rows.filter((x) => x !== old)
    next.tombstones = [...c.tombstones, value.itemId]
    return next
  }
  const item = itemOf(value)
  requireDraft(
    item.title.trim() &&
      item.title.length <= 120 &&
      (item.place?.length ?? 0) <= 120 &&
      (old || c.rows.length < 30)
  )
  requireDraft(old?.scope !== 'home' || item.scope === 'home')
  const changed = fields.filter((k) => old?.[k] !== item[k])
  const updated: CardRow = {
    ...item,
    origin: 'manual',
    manualFields: [...new Set([...(old?.manualFields ?? []), ...changed])],
    fieldRev: { ...old?.fieldRev, ...Object.fromEntries(changed.map((k) => [k, editRev])) }
  }
  if (old) next.rows[c.rows.indexOf(old)] = updated
  else next.rows.push(updated)
  return next
}
export function amend(c: ChatCard, p: Proposal, base: number): ChatCard {
  requireDraft(!c.locked && !c.bindings.sourceId && p.op === 'amend')
  const editRev = c.editRev + 1
  let rows = c.rows.map((r) => ({ ...r, fieldRev: { ...r.fieldRev } }))
  const tombstones = [...c.tombstones]
  let changed = ''
  const touched = new Set<string>()
  for (const change of p.changes) {
    const { field, value } = change
    if (field === 'kind' || field === 'minutes') throw new CommandError('REVIEW_REQUIRED')
    if (field === 'item') {
      const found = rows.filter((x) => x.kind === 'item' && x.title === value)
      if (change.action === 'remove') {
        requireDraft(found.length === 1 && base === c.editRev)
        rows = rows.filter((x) => x !== found[0])
        tombstones.push(found[0].itemId)
        changed = '已删除' + value
      } else if (!found.length) {
        const parents = rows.filter((r) => r.kind === 'meeting')
        requireDraft(parents.length === 1 && rows.length < 30 && base === c.editRev)
        rows.push(row({ kind: 'item', title: value, date: parents[0].date }, parents[0].scope))
        changed = '已补充' + value
      }
      continue
    }
    const matches = rows.filter((r) => r.kind === change.rowKind)
    requireDraft(matches.length === 1)
    const target = matches[0],
      key = target.itemId + field
    requireDraft(
      !touched.has(key) && (!target.manualFields.includes(field) || target.fieldRev[field] <= base)
    )
    touched.add(key)
    if (field === 'date' && target.kind === 'meeting') {
      const parent = activityGroups(c.title, rows).find((g) => rows[g.index] === target)
      for (const index of parent?.checks ?? []) {
        const child = rows[index]
        if (child.manualFields.includes('date')) continue
        child.date = value
        child.fieldRev.date = editRev
      }
    }
    if (field === 'time') delete target.candidates
    target[field] = value
    target.fieldRev[field] = editRev
    changed = { time: '时间', date: '日期', place: '地点' }[field] + '改为 ' + value
  }
  return { ...c, rows, editRev, tombstones, changed: changed || '已核对，没有重复添加' }
}
