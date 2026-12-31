import { expect, test } from 'vitest'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { mockChat } from '../../apps/miniprogram/src/services/mock/notice'
import { createCard, editRow, amend, reviewOf } from '../../apps/miniprogram/src/services/chat/card'
import { groups, plansOf } from '../../apps/miniprogram/src/services/chat/group'
import { mergePreparation } from '../../apps/miniprogram/src/services/chat/preparation'
import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'
import { message, correction } from './fixtures'

test('通知、更正、补充改同卡，建议编辑和删除保留，一级计划按稳定键', async () => {
  const rt = new Runtime(),
    bus = createSchedule(rt, [])
  const [first, second] = await Promise.all([mockChat(rt, message()), mockChat(rt, message(correction))])
  const c = createCard('c', first.proposals[0])
  const [due, trip] = groups(c)
  expect(groups(c)).toHaveLength(2)
  expect(c.rows[due.index]).toMatchObject({ date: '2026-12-29', time: '21:00' })
  expect(c.rows[trip.index]).toMatchObject({ date: '2026-12-30', time: '08:00', place: '学校东门' })
  expect(trip.checks.map((i) => c.rows[i].title)).toEqual(['穿运动校服', '带水壶', '带遮阳帽'])
  c.plans[trip.groupKey] = { childId: 'kid' }
  const { title, reviewedItems } = reviewOf(c)
  const p = await bus.call('preparation.preview', {
    familyId: 'A',
    notice: { title, items: reviewedItems.map(({ itemId, scope, ...x }) => x) }
  })
  expect(p.decisions.length).toBeGreaterThan(1)
  c.preparation = {
    ...p,
    decisions: p.decisions.map((d, i) =>
      i === 0 ? { ...d, state: 'removed' } : i === 1 ? { ...d, state: 'edited', title: '自带水杯' } : d
    )
  }
  const next = amend(c, second.proposals[0], c.editRev)
  expect(next.cardId).toBe(c.cardId)
  expect(next.rows[trip.index]).toMatchObject({ time: '07:50', place: '学校东门' })
  expect(next.rows[due.index]).toEqual(c.rows[due.index])
  expect(mergePreparation(next.preparation, p)?.decisions).toEqual(c.preparation.decisions)
  expect(plansOf(next)).toEqual([{ index: trip.index, childId: 'kid' }])
  expect(groups(next)[1].groupKey).toBe(trip.groupKey)
  const plus = amend(next, (await mockChat(rt, message('再带一把雨伞'))).proposals[0], next.editRev)
  expect(groups(plus)[1].checks).toHaveLength(4)
})
test('冲突可手改，晚到补丁和删除行不覆盖手改，不依赖家庭记忆', async () => {
  const rt = new Runtime()
  rt.agentAvailable = false
  const c = createCard('c', (await mockChat(rt, message('周三春游8点集合，9点集合'))).proposals[0])
  expect(c.rows[0].candidates).toEqual(['08:00', '09:00'])
  const edited = editRow(c, { ...c.rows[0], time: '10:00', candidates: undefined })
  const fix = (await mockChat(rt, message('改成七点五十'))).proposals[0]
  expect(() => amend(edited, fix, c.editRev)).toThrow()
  expect(edited.rows[0].time).toBe('10:00')
  const empty = editRow(edited, edited.rows[0], true)
  expect(empty.tombstones).toContain(c.rows[0].itemId)
  expect(() => reviewOf(empty)).toThrow()
})

test('连续逗号中的回执、活动分别取日期，中文更正保留地点和要求', async () => {
  const rt = new Runtime()
  const result = await mockChat(
    rt,
    message('各位家长，12月29日前提交春游回执，12月30日上午8点在学校东门集合，请穿校服，带好水壶。')
  )
  const card = createCard('c', result.proposals[0])
  const [a, b] = groups(card)
  expect(card.rows[a.index]).toMatchObject({ kind: 'deadline', date: '2026-12-29', title: '提交春游回执' })
  expect(card.rows[a.index].time).toBeUndefined()
  expect(card.rows[b.index]).toMatchObject({ date: '2026-12-30', time: '08:00', place: '学校东门' })
  const change = await mockChat(rt, message('老师说集合时间改成七点五十，其他不变。'))
  const after = amend(card, change.proposals[0], 0)
  expect(after.rows[b.index]).toMatchObject({ time: '07:50', place: '学校东门' })
  expect(b.checks.map((i) => after.rows[i].title)).toEqual(['穿校服', '带水壶'])
})

test('切换活动孩子清空前一个孩子的建议，计划保持绑定一级事项', async () => {
  const { withPlans, activityPlan } = await import('../../apps/miniprogram/src/services/chat/group')
  const rt = new Runtime(),
    bus = createSchedule(rt, [])
  const c = createCard('c', (await mockChat(rt, message())).proposals[0])
  const review = reviewOf(c)
  const p = await bus.call('preparation.preview', {
    familyId: 'A',
    notice: { title: review.title, items: review.reviewedItems.map(({ itemId, scope, ...x }) => x) }
  })
  c.preparation = { ...p, childId: 'kid1' }
  const index = groups(c)[1].index
  const next = withPlans(c, [{ index, childId: 'kid2' }])
  expect(activityPlan(next)?.childId).toBe('kid2')
  expect(next.preparation).toBeUndefined()
})
