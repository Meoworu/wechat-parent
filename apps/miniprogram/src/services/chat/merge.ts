import { chatDays, CommandError, isPrivate, pending, type CardKind, type Proposal } from '@orange/contracts'
import { amend, createCard, type ChatCard } from './card'
import { groups } from './group'

type Patch = Extract<Proposal, { op: 'amend' }>
type Creation = Extract<Proposal, { op: 'create' }>
export const kindNames = { home: '家庭待办', list: '公共清单', activity: '团体活动', help: '单次帮忙' }

function check(value: unknown): asserts value {
  if (!value) throw new CommandError('REVIEW_REQUIRED')
}
export function candidates(cards: ChatCard[], p: Patch, day: string, names?: Record<string, string>) {
  const selector = p.selector ?? ''
  const dates = chatDays(selector, day)
  const words = selector
    .replace(
      /(?:(?:\d{4})[年-])?\d{1,2}[月-]\d{1,2}日?|(?:本|这|下)?(?:周|星期)[日一二三四五六天]|[今明后](?:天|早|晚)/g,
      ''
    )
    .replace(/^(?:把|帮我|请把)|那场|那张|这场|那件|的|[\s，,]/g, '')
  const hits = cards.filter((c) => {
    const labels = names ?? c.childNames ?? {}
    const children = Object.values(c.plans).map((plan) => plan.childId && labels[plan.childId])
    const text = [c.title, ...c.rows.flatMap((r) => [r.title, r.place]), ...children].join(' ')
    if (dates.length && !c.rows.some((r) => r.date && dates.includes(r.date)) && !text.includes(selector))
      return false
    if (
      /上午|早上|下午|晚上/.test(words) &&
      !text.includes(words.match(/上午|早上|下午|晚上/)![0]) &&
      !c.rows.some((r) => r.time && (/上午|早上/.test(words) ? r.time < '12:00' : r.time >= '12:00'))
    )
      return false
    const keyword = words.replace(/上午|早上|下午|晚上|集合时间|截止时间|^集合$|^截止$/g, '')
    if (!keyword) return true
    if (text.includes(keyword)) return true
    // 名字和事件可在不同字段，须同时命中。
    const child = [...Object.values(labels), '大宝', '二宝', '三宝'].find((n) => n && keyword.includes(n))
    return !!child && text.includes(child) && text.includes(keyword.replace(child, ''))
  })
  const roles = p.changes.flatMap((x) => ('rowKind' in x && x.field !== 'item' ? [x.rowKind] : []))
  if (!selector && roles.every((r) => r === 'meeting')) return hits
  const matching = hits.filter((c) =>
    roles.every((role) => groups(c).some((g) => c.rows[g.index].kind === role))
  )
  return matching.length ? matching : hits
}

export function publicDraft(c: ChatCard, names: string[]): Creation | undefined {
  names = [...names, ...Object.values(c.childNames ?? {})]
  if (c.locked || isPrivate(c.title, names)) return
  const facts = c.rows
    .filter(
      (r) =>
        r.scope === 'public' && !pending(r) && !isPrivate(r.title, names) && !isPrivate(r.place ?? '', names)
    )
    .map(({ title, date, time, place, kind }) => ({ title, date, time, place, kind, evidence: [] }))
  if (facts.length) return { op: 'create', kind: 'list', title: c.title, facts, evidence: [], hints: [] }
}

export function retype(c: ChatCard, kind: CardKind): ChatCard {
  const bound = !!(c.bindings.sourceId || c.bindings.copyId || c.bindings.taskId)
  check(!c.locked || bound)
  const base = bound
    ? createCard(c.conversationId, {
        op: 'create',
        kind: 'home',
        title: c.title,
        facts: c.rows.map(({ title, kind, date, time, place, candidates }) => ({
          title,
          kind,
          date,
          time,
          place,
          candidates,
          evidence: []
        })),
        evidence: [],
        hints: []
      })
    : c
  return {
    ...base,
    originalCardId: bound ? c.cardId : c.originalCardId,
    kind,
    typeOrigin: 'user',
    editRev: base.editRev + 1,
    proposal: undefined,
    changed: bound ? '新草稿，原日程不变' : '已改为' + kindNames[kind],
    rows: base.rows.map((r) => (kind === 'list' ? r : { ...r, scope: 'home' }))
  }
}

export function merge(c: ChatCard, p: Patch, base: number): ChatCard {
  const bound = !!(c.bindings.sourceId || c.bindings.copyId || c.bindings.taskId)
  check(!c.locked || bound)
  const type = p.changes.find((x) => x.field === 'kind')
  if (type) {
    check(p.changes.length === 1 && base === c.editRev)
    return retype(c, type.value)
  }
  const changes: Patch['changes'] = []
  const diffs: NonNullable<ChatCard['proposal']>['changes'] = []
  let protect = bound
  for (const x of p.changes) {
    if (x.field === 'kind') continue
    if (x.field === 'item') {
      const found = c.rows.find((r) => r.kind === 'item' && r.title === x.value)
      if (x.action === 'add' && found) continue
      check(x.action === 'add' || found)
      protect ||= base !== c.editRev || found?.origin === 'manual'
      diffs.push({
        itemId: found?.itemId ?? '',
        field: 'item',
        before: found?.title ?? '无',
        after: x.action === 'remove' ? '删除' : x.value
      })
      changes.push(x)
      continue
    }
    const roots = groups(c).map((g) => c.rows[g.index])
    const matches = roots.filter((r) => r.kind === x.rowKind)
    const row =
      matches.length === 1
        ? matches[0]
        : roots.length === 1 && x.rowKind !== 'deadline'
          ? roots[0]
          : undefined
    check(row)
    const rowKind = row.kind
    const set = (field: 'date' | 'time' | 'place', value: string) => {
      if (row[field] === value) return
      protect ||= row.manualFields.includes(field) || (row.fieldRev[field] ?? 0) > base
      diffs.push({ itemId: row.itemId, field, before: row[field] ?? '待确认', after: value })
      changes.push({ action: 'set', field, value, rowKind })
    }
    if (x.field === 'minutes') {
      check(row.time)
      const [hour, min] = row.time.split(':').map(Number)
      const minutes = hour * 60 + min + x.value
      if (minutes < 0 || minutes >= 1440) {
        check(row.date)
        const ms = Date.parse(row.date + 'T00:00:00Z') + Math.floor(minutes / 1440) * 86400000
        set('date', new Date(ms).toISOString().slice(0, 10))
      }
      set('time', new Date(((minutes + 1440) % 1440) * 60000).toISOString().slice(11, 16))
    } else set(x.field, x.value)
  }
  if (!diffs.length) return { ...c, changed: '已核对，没有重复添加' }
  if (protect)
    return {
      ...c,
      proposal: {
        changes: diffs,
        scope: bound ? 'home' : 'draft',
        expectedVersion: c.bindings.taskVersion ?? c.bindings.copyVersion ?? c.bindings.revision ?? c.editRev
      },
      changed: bound ? '日程未改，先看看变化' : '保留了你的修改'
    }
  return amend({ ...c, proposal: undefined }, { ...p, changes }, base)
}

// 只在同一事件内折叠完全相同的事实，不用标题跨卡合并。
export function uniqueFacts(p: Creation): Creation {
  const facts: Creation['facts'] = []
  const indices = new Map<string, number>()
  const remap = p.facts.map((f) => {
    const key = JSON.stringify([f.kind, f.title, f.date, f.time, f.place, f.candidates])
    const seen = indices.get(key)
    if (seen !== undefined) return seen
    indices.set(key, facts.length)
    return facts.push(f) - 1
  })
  const hints = p.hints.map((h) => ({ ...h, index: remap[h.index] }))
  return {
    ...p,
    facts,
    hints: hints.filter(
      (h, i) =>
        hints.findIndex((a) => a.index === h.index && a.kind === h.kind && a.subject === h.subject) === i
    )
  }
}

export const outside = { list: '发布任务', activity: '叫上朋友一起', help: '请人帮忙' }
export function missingFor(c: ChatCard) {
  const rows = groups(c).map((g) => c.rows[g.index])
  if (c.kind === 'home') return []
  if (c.kind === 'list') return c.rows.some((r) => r.scope === 'public' && !pending(r)) ? [] : ['公共事项']
  const main = rows.find((r) => r.kind === 'meeting') ?? rows[0]
  const needsTime = c.kind === 'activity' || /接|送/.test(c.title + (main?.title ?? ''))
  return [
    !main?.date ? '日期' : '',
    needsTime && !main?.time ? '时间' : '',
    c.kind === 'activity' && !main?.place ? '地点' : ''
  ].filter(Boolean)
}

// 同轮重叠截图须有同一主事项或完全相同的内容。已手改、已保存的卡不自动合并。
export function overlap(a: ChatCard, b: ChatCard): ChatCard | undefined {
  if (a.editRev || a.locked || a.kind !== b.kind || a.title !== b.title || a.bindings.sourceId) return
  const key = (r: ChatCard['rows'][number]) => JSON.stringify([r.kind, r.title, r.date, r.place])
  const same = (r: ChatCard['rows'][number]) => a.rows.find((x) => key(r) === key(x))
  if (
    !b.rows.some((r) => r.kind !== 'item' && r.date && same(r)) &&
    !(a.rows.length === b.rows.length && b.rows.every((r) => same(r)?.time === r.time && same(r)))
  )
    return
  const rows = [...a.rows],
    hints = [...a.hints]
  for (const r of b.rows) {
    const old = same(r)
    if (!old) rows.push(r)
    else if (old.time !== r.time || r.candidates) {
      const times = [
        ...new Set(
          [...(old.candidates ?? []), old.time, ...(r.candidates ?? []), r.time].filter(
            (t): t is string => !!t
          )
        )
      ]
      rows[rows.indexOf(old)] = {
        ...old,
        time: times.length === 1 ? times[0] : undefined,
        candidates: times.length > 1 ? times : undefined
      }
    }
    const itemId = old?.itemId ?? r.itemId
    for (const h of b.hints)
      if (
        h.itemId === r.itemId &&
        !hints.some((v) => v.itemId === itemId && h.kind === v.kind && h.subject === v.subject)
      )
        hints.push({ ...h, itemId })
  }
  return { ...a, rows, hints }
}
