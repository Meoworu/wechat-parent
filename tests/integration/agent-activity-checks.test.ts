import { expect, test } from 'vitest'
import { type Bus, type ReviewItem, activityGroups } from '../../packages/contracts/src'
import { setup } from './schedule-fixture'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'
const date = '2026-12-30'
const facts: ReviewItem[] = [
  {
    title: '集合',
    kind: 'meeting',
    date,
    time: '07:50',
    place: '学校东门',
    itemId: 'meeting',
    scope: 'public'
  },
  { title: '穿运动校服', kind: 'item', date, itemId: 'uniform', scope: 'public' },
  { title: '带水壶', kind: 'item', date, itemId: 'water', scope: 'public' },
  {
    title: '签好春游回执',
    kind: 'deadline',
    date: '2026-12-29',
    time: '21:00',
    itemId: 'receipt',
    scope: 'public'
  }
]
test('按活动日期排序，单独截止、异日、接送、不同时间和待确认事项不混入集合', () => {
  const groups = activityGroups('春游清单', [
    ...facts,
    { ...facts[2], date: '2026-12-31' },
    { ...facts[1], title: '接孩子放学' },
    { ...facts[1], time: '15:00' },
    { ...facts[1], date: undefined }
  ])
  expect(groups.map((g) => g.index)).toEqual([3, 0, 6, 5, 4, 7])
  expect(groups[1]).toMatchObject({ title: '春游', checks: [1, 2] })
  expect(
    activityGroups('春游', [...facts, { ...facts[0], time: '15:00' }]).filter((g) => g.checks.length)
  ).toHaveLength(0)
})
test.each(['cloud', 'mock'])(
  '%s 两个一级待办，子项可勾选和重试，不能分工，重复领取不丢打卡',
  async (mode) => {
    const bus: Bus = mode === 'cloud' ? setup().a : createSchedule(new Runtime(), [])
    const { familyId } = await bus.call('session.open', {})
    const notice = { title: '春游清单', items: facts.map(({ itemId, scope, ...f }) => f) }
    const preparation = await bus.call('preparation.preview', { familyId, notice })
    const saved = await bus.call('source.save', {
      familyId,
      revision: 0,
      operationId: 'save',
      title: notice.title,
      reviewedItems: facts,
      preparation
    })
    const input = { familyId, sourceId: saved.sourceId, operationId: 'claim', expectedVersion: 1 }
    await expect(
      bus.call('checklist.claim', {
        ...input,
        plans: [{ index: 1, homeSchedule: { date, precision: 'minute', time: '07:00' } }]
      })
    ).rejects.toThrow('INVALID_INPUT')
    for (let i = 0; i < 5; i++) if ((await bus.call('checklist.claim', input)).state === 'ready') break
    const read = async () => {
      const r = await bus.call('schedule.list', { familyId })
      if (!('groups' in r)) throw Error()
      return r.groups.flatMap((g) => g.tasks)
    }
    const tasks = await read()
    expect(tasks.map((t) => t.title)).toEqual(['签好春游回执', '春游'])
    const activity = tasks[1]
    expect(activity.checklist?.map((c) => c.title)).toEqual([
      '穿运动校服',
      '带水壶',
      ...preparation.decisions.map((d) => d.title)
    ])
    const check = {
      familyId,
      taskId: activity.taskId,
      itemId: 'uniform',
      expectedVersion: 0,
      done: true,
      operationId: 'check'
    }
    await bus.call('task.check', check)
    await expect(
      bus.call('task.check', { ...check, itemId: 'unknown', operationId: 'wrong' })
    ).rejects.toThrow('FORBIDDEN')
    await expect(
      bus.call('assignment.choose', {
        familyId,
        taskId: 'uniform',
        expectedVersion: 1,
        caregiverId: null,
        intent: 'once',
        operationId: 'assign'
      })
    ).rejects.toThrow('FORBIDDEN')
    await bus.call('task.check', { ...check, itemId: 'water', operationId: 'other' })
    await bus.call('task.check', check)
    await bus.call('checklist.claim', { ...input, operationId: 'again' })
    const current = (await read())[1]
    expect(current.done).toBe(false)
    expect(current.checklist?.filter((c) => c.done)).toHaveLength(2)
    expect(current.version).toBe(activity.version)
    await expect(bus.call('task.check', { ...check, operationId: 'stale', done: false })).rejects.toThrow(
      'STALE_VERSION'
    )
    await bus.call('task.check', { ...check, operationId: 'undo', done: false, expectedVersion: 1 })
    expect((await read())[1].checklist?.filter((c) => c.done).map((c) => c.itemId)).toEqual(['water'])
  }
)
test('没有集合时刻但有明确活动日期，穿戴与物品仍归到当天活动', () => {
  const rows = [facts[1], facts[2], facts[3]]
  expect(activityGroups('春游', rows)).toEqual([
    { index: 2, title: '签好春游回执', checks: [] },
    { index: 0, title: '春游', checks: [0, 1] }
  ])
  expect(activityGroups('班级清单', rows)).toHaveLength(3)
})
