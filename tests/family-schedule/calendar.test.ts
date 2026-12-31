import { test, expect, vi } from 'vitest'
import { calendarEvent, CalendarWriter } from '../../apps/miniprogram/src/services/calendar'
import { createSchedule, spring } from '../../apps/miniprogram/src/services/mock/schedule'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'

const taskAt = Date.parse('2026-12-30T16:30:00+08:00')
const now = taskAt - 3600000
test('单次家长会与每周三游泳课，秒级提前量，避免导出私人字段', () => {
  expect(calendarEvent('家长会', taskAt, now, 0, 'once')).toEqual({
    title: '家长会',
    startTime: taskAt / 1000,
    alarm: true,
    alarmOffset: 0
  })
  expect(calendarEvent('游泳课', taskAt, now, 30, 'week')).toEqual({
    title: '游泳课',
    startTime: taskAt / 1000,
    alarm: true,
    alarmOffset: 1800,
    repeatInterval: 'week'
  })
  expect(() => calendarEvent('游泳课', taskAt, now, 30, 'month')).toThrow()
  expect(() => calendarEvent('游泳课', taskAt, taskAt, 0, 'once')).toThrow()
  expect(() => calendarEvent('游泳课', taskAt, taskAt - 1, 30, 'day')).toThrow()
})
async function setup() {
  const rt = new Runtime()
  rt.now = () => new Date(now)
  const bus = createSchedule(rt, spring())
  const familyId = 'A'
  await bus.call('caregiver.bindSelf', {
    familyId,
    caregiverId: 'mom',
    expectedVersion: 1,
    operationId: 'bind'
  })
  const { task } = await bus.call('task.create', {
    familyId,
    localItemId: 'meet',
    operationId: 'make',
    caregiverId: 'mom',
    title: '大宝家长会',
    homeSchedule: { date: '2026-12-30', time: '16:30', precision: 'minute' }
  })
  return { task, bus, rt }
}
test.each(['denied', 'cancel', 'failed', 'unsupported', 'success'] as const)(
  '主动添加防连点 %s，未开启微信且仍能打卡',
  async (result) => {
    const { task, bus } = await setup()
    const writer = new CalendarWriter()
    const adapter = vi.fn(async () => result)
    const run = () => writer.add(bus, task, '家长会', 30, 'once', adapter)
    const both = await Promise.all([run(), run()])
    expect(both).toEqual([result, 'busy'])
    expect(adapter).toHaveBeenCalledOnce()
    expect(JSON.stringify(adapter.mock.calls[0])).not.toMatch(/大宝|familyId|caregiver|taskId|actorId/)
    const { familyId, taskId } = task
    expect((await bus.call('reminder.options', { familyId, taskId })).state).toBe('off')
    await bus.call('task.setDone', { familyId, taskId, expectedVersion: 0, operationId: 'check', done: true })
    await expect(run()).rejects.toThrow()
    expect(adapter).toHaveBeenCalledOnce()
  }
)
test('改派或旧页无法调用日历', async () => {
  const { task, bus } = await setup()
  const { familyId, taskId } = task
  await bus.call('assignment.choose', {
    familyId,
    taskId,
    expectedVersion: 1,
    operationId: 'assign',
    caregiverId: 'dad',
    intent: 'once'
  })
  const adapter = vi.fn()
  await expect(new CalendarWriter().add(bus, task, '家长会', 0, 'once', adapter)).rejects.toThrow()
  expect(adapter).not.toHaveBeenCalled()
})
test('AI-06 已保存的家长会只有本人主动选择才调用日历，取消不影响打卡', async () => {
  const rt = new Runtime()
  rt.now = () => new Date(now)
  const bus = createSchedule(rt, [])
  const familyId = 'A'
  const source = await bus.call('source.save', {
    familyId,
    operationId: 's',
    draftRef: 'family_meet',
    membershipGeneration: 1,
    revision: 0,
    title: '家长会',
    reviewedItems: [
      {
        itemId: 'one',
        kind: 'meeting',
        title: '家长会',
        scope: 'public',
        date: '2026-12-30',
        time: '16:30',
        place: '学校礼堂'
      }
    ]
  })
  await bus.call('checklist.claim', {
    familyId,
    sourceId: source.sourceId,
    expectedVersion: 1,
    operationId: 'claim'
  })
  const page = await bus.call('schedule.list', { familyId })
  if (!('groups' in page)) throw Error()
  const { taskId } = page.groups[0].tasks[0]
  const { task } = await bus.call('assignment.choose', {
    familyId,
    taskId,
    operationId: 'choose',
    expectedVersion: 1,
    caregiverId: 'mom',
    intent: 'firstChoice'
  })
  const adapter = vi.fn(async () => 'cancel' as const)
  const add = () => new CalendarWriter().add(bus, task, '家长会', 30, 'once', adapter)
  await expect(add()).rejects.toThrow('FORBIDDEN')
  expect(adapter).not.toHaveBeenCalled()
  await bus.call('caregiver.bindSelf', {
    familyId,
    operationId: 'bind',
    expectedVersion: 1,
    caregiverId: 'mom'
  })
  expect(await add()).toBe('cancel')
  expect(adapter).toHaveBeenCalledOnce()
  expect((await bus.call('reminder.options', { familyId, taskId })).state).toBe('off')
  expect(
    (
      await bus.call('task.setDone', {
        familyId,
        taskId,
        operationId: 'done',
        expectedVersion: 0,
        done: true
      })
    ).task.done
  ).toBe(true)
})
