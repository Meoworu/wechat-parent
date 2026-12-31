import { expect, test } from 'vitest'
import rows from '../../specs/001-family-schedule/contracts/cases.json'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule, spring } from '../../apps/miniprogram/src/services/mock/schedule'
import type { Bus, Input } from '../../packages/contracts/src'

export async function list(bus: Bus, familyId = 'A', childId?: string) {
  const result = await bus.call('schedule.list', { familyId, childId })
  if (!('groups' in result)) throw Error('缺少完整列表')
  return result
}
test('001-22 新增重试、重开和跨家拒绝', async () => {
  const runtime = new Runtime()
  const bus = createSchedule(runtime, [])
  const { input, expect: result } = rows[21]
  const payload = { familyId: 'A', localItemId: input.localItemId!, title: input.title!, operationId: 'write' }
  const first = await bus.call('task.create', payload)
  const again = await bus.call('task.create', payload)
  expect(again).toEqual(first)
  await expect(bus.call('task.create', { ...payload, title: '新标题' })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
  await bus.call('task.create', { ...payload, operationId: 'other' })
  await bus.call('session.open', {})
  const view = await list(bus)
  expect(view.remaining).toBe(result.remaining)
  expect(view.groups[0].tasks.filter(t => t.copyId)).toHaveLength(result.copies!)
  expect(view.groups[0].tasks.filter(t => t.sourceFacts)).toHaveLength(result.publicItems!)
  runtime.actor = 'mock-b'
  await expect(list(bus)).rejects.toThrow('FORBIDDEN')
  await expect(bus.call('task.edit', { familyId: 'B', taskId: first.task.taskId, title: '改',
    operationId: 'edit', expectedVersion: 1 })).rejects.toThrow('FORBIDDEN')
  await expect(bus.call('task.create', { ...payload, familyId: 'B', copyId: 'spring' })).rejects.toThrow('FORBIDDEN')
})
test('001-23 同版本跨日全量返回，逾期独立', async () => {
  const runtime = new Runtime()
  const seed = spring()
  seed[0].done = true
  const bus = createSchedule(runtime, seed)
  const before = await list(bus)
  const query = { familyId: 'A', knownRevision: before.viewRevision, knownScope: before.scope }
  expect(await bus.call('schedule.list', query)).not.toHaveProperty('groups')
  runtime.advanceDay()
  const after = await bus.call('schedule.list', query)
  if (!('groups' in after)) throw Error('跨日未刷新')
  expect([before.remaining, after.remaining]).toEqual(rows[22].expect.remaining)
  expect(after.groups.find(g => g.day === 'overdue')?.tasks).toHaveLength(rows[22].expect.overdue!)
})
test('不允许注入事实或分工，编辑不覆盖老师期限', async () => {
  const bus = createSchedule(new Runtime())
  const edit = { taskId: 'a', expectedVersion: 1, operationId: 'edit', familyId: 'A', title: '回执' }
  const invalid = { ...edit, responsibleCaregiverId: 'dad' }
  await expect(bus.call('task.edit', invalid)).rejects.toThrow('INVALID_INPUT')
  const result = await bus.call('task.edit', edit)
  expect(result.task.sourceFacts?.time).toBe('21:00')
  await expect(bus.call('task.edit', { ...edit, operationId: 'new' })).rejects.toThrow('STALE_VERSION')
  const forged = { ...edit, localItemId: 'a', sourceFacts: {} } as Input<'task.create'>
  await expect(bus.call('task.create', forged)).rejects.toThrow('INVALID_INPUT')
})

test('001-06 / 07 失败不写入，按目标打卡和撤销，重开顺序不变', async () => {
  const runtime = new Runtime()
  const bus = createSchedule(runtime)
  const remaining: number[] = []
  runtime.nextWrite = 'fail'
  const set = (taskId: string, done: boolean, index: number) => bus.call('task.setDone', {
    familyId: 'A', done, taskId, expectedVersion: done ? 0 : 1, operationId: 'op' + index
  })
  await expect(set('a', true, 0)).rejects.toThrow('OFFLINE')
  expect((await list(bus)).remaining).toBe((rows[6].expect.remaining as number[])[1])
  for (const [taskId, done] of rows[5].input.doneTargets!) {
    await set(String(taskId), Boolean(done), remaining.length)
    const view = await list(bus)
    remaining.push(view.remaining)
    expect(view.groups[0].tasks.map(t => t.taskId)).toEqual(['a','b'])
  }
  expect(remaining).toEqual(rows[5].expect.remaining)
})
test('001-24 同版本按孩子独立计数', async () => {
  const seed = spring().map((t,i) => ({ ...t, childId: [ 'child-1', 'child-2', 'child-2', undefined ][i],
    homeSchedule: { date: '2026-12-29', precision: 'day' as const } }))
  const bus = createSchedule(new Runtime(), seed)
  const all = await list(bus)
  const counts = [all.remaining]
  for (const childId of ['child-1','child-2']) {
    const data = await bus.call('schedule.list', { familyId: 'A', childId,
      knownRevision: all.viewRevision, knownScope: all.scope })
    counts.push('remaining' in data ? data.remaining : -1)
  }
  expect(counts).toEqual((rows[23].expect.remaining as number[]).slice(0,3))
})
