import { expect, test } from 'vitest'
import { createCard, editRow } from '../../apps/miniprogram/src/services/chat/card'
import { candidates, merge, publicDraft, retype } from '../../apps/miniprogram/src/services/chat/merge'
import { mockChat } from '../../apps/miniprogram/src/services/mock/notice'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { message } from './fixtures'

const trip = async () => createCard('c', (await mockChat(new Runtime(), message())).proposals[0])
const earlier = {
  op: 'amend',
  evidence: [] as { segmentId: string; start: number; end: number }[],
  changes: [{ action: 'set', field: 'minutes', rowKind: 'meeting', value: -30 }]
} as const
test('按原日期、角色和本家孩子选择，改时不动回执', async () => {
  const a = await trip(),
    b = await trip()
  b.plans[b.rows[0].itemId] = { childId: 'b' }
  const p = { ...earlier, changes: [...earlier.changes], selector: '二宝周三的春游' }
  expect(candidates([a, b], p, message().date, { b: '二宝' })).toEqual([b])
  const next = merge(b, p, 0)
  expect(next.rows[0].time).toBe('07:30')
  expect(next.rows.find((r) => r.kind === 'deadline')?.time).toBe('21:00')
})
test('切换只重建公共行，删除的物品、新家庭和手改时间不被迟到结果覆盖', async () => {
  const c = await trip()
  const edited = editRow(c, { ...c.rows[0], time: '10:30' })
  const next = merge(edited, { ...earlier, changes: [...earlier.changes] }, 0)
  expect(next.rows[0].time).toBe('10:30')
  expect(next.proposal?.changes[0].after).toBe('10:00')
  const mixed = editRow(c, { ...c.rows[1], scope: 'home' })
  mixed.plans.x = { childId: 'old' }
  const draft = publicDraft(mixed, [])!
  expect(draft.facts).toHaveLength(4)
  expect(JSON.stringify(draft)).not.toContain('old')
  expect(retype(mixed, 'activity').rows[1].scope).toBe('home')
})
test('同一事件的重复物品合并，保留不同日期与动作阶段并重映射提示', async () => {
  const { uniqueFacts } = await import('../../apps/miniprogram/src/services/chat/merge')
  const f = { kind: 'item' as const, title: '带水壶', date: '2026-12-29', evidence: [] }
  const p = uniqueFacts({
    op: 'create',
    kind: 'home',
    title: '春游',
    evidence: [],
    facts: [f, f, { ...f, date: '2026-12-30' }, { ...f, title: '回家洗水壶' }],
    hints: [{ index: 2, kind: 'outdoor' }]
  })
  expect(p.facts).toHaveLength(3)
  expect(p.hints[0].index).toBe(1)
})
