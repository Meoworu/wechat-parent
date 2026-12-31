import { expect, test, vi } from 'vitest'
import rows from '../../specs/001-family-schedule/contracts/cases.json'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule, spring } from '../../apps/miniprogram/src/services/mock/schedule'
import { HomeState } from '../../apps/miniprogram/src/pages/home/state'

function setup(seed = spring()) {
  const runtime = new Runtime()
  const bus = createSchedule(runtime, seed)
  const state = new HomeState(bus, runtime.session(), () => {})
  return { state, runtime, bus }
}
test('只有全家待办成功加载且列表为空时才显示小橘子引导', async () => {
  const { state, bus } = setup([])
  expect(state.showEmptyGuide).toBe(false)
  await state.refresh()
  expect(state.showEmptyGuide).toBe(true)
  vi.spyOn(bus, 'call').mockRejectedValueOnce(new Error('offline'))
  await state.refresh()
  expect(state.showEmptyGuide).toBe(false)
  await state.refresh()
  expect(state.showEmptyGuide).toBe(true)

  const future = setup(spring().slice(2).map(task => ({ ...task, childId: 'child-2' }))).state
  await future.refresh()
  expect(future.remaining).toBe(0)
  expect(future.view?.groups).toHaveLength(1)
  expect(future.showEmptyGuide).toBe(false)
  await future.refresh('child-1')
  expect(future.view?.groups).toEqual([])
  expect(future.showEmptyGuide).toBe(false)
})
test('001-06 同行快速撤销与异行并发，始终原位', async () => {
  const { state } = setup()
  await state.refresh()
  const remaining: number[] = []
  const writes = rows[5].input.doneTargets!.map(([id]) => {
    const write = state.toggle(String(id))
    remaining.push(state.remaining)
    return write
  })
  expect(remaining).toEqual(rows[5].expect.remaining)
  await Promise.all(writes)
  await state.refresh()
  expect(state.view?.groups[0].tasks.map(t => [t.taskId, t.done])).toEqual([['a',true],['b',false]])
})
test('001-07 明确失败回滚，原行重试，丢响应先核对', async () => {
  const { state, runtime, bus } = setup()
  await state.refresh()
  runtime.nextWrite = 'fail'
  const write = state.toggle('a')
  const before = state.remaining
  await write
  expect([before, state.remaining]).toEqual(rows[6].expect.remaining)
  expect(state.status('a')).toBe('failed')
  runtime.nextWrite = 'loseReply'
  const calls = vi.spyOn(bus, 'call')
  await state.retry('a')
  expect(calls.mock.calls.map(c => c[0])).toEqual(['task.setDone','operation.status'])
  expect(state.remaining).toBe(1)
  expect(state.status('a')).toBeUndefined()
})
test('001-24 旧范围晚到不能覆盖新范围', async () => {
  const seed = spring().map((t,i) => ({ ...t, childId: ['child-1','child-2','child-2',undefined][i],
    homeSchedule: { date: '2026-12-29', precision: 'day' as const } }))
  const { state, runtime } = setup(seed)
  const counts = []
  await state.refresh()
  counts.push(state.remaining)
  await state.refresh('child-1')
  counts.push(state.remaining)
  runtime.delay = 20
  const late = state.refresh('child-1')
  runtime.delay = 0
  await state.refresh('child-2')
  counts.push(state.remaining)
  await late
  counts.push(state.remaining)
  await state.refresh()
  counts.push(state.remaining)
  expect(counts).toEqual(rows[23].expect.remaining)
})
test('别的成员已修改，刷新后再手动决定是否重试', async () => {
  const { state, bus } = setup()
  await state.refresh()
  for (const version of [0,1]) {
    await bus.call('task.setDone', { familyId: 'A', taskId: 'a', done: !version,
      expectedVersion: version, operationId: 'other' + version })
  }
  await state.toggle('a')
  expect(state.remaining).toBe(2)
  expect(state.status('a')).toBe('failed')
  await state.retry('a')
  expect(state.remaining).toBe(1)
})

test('同范围旧读不能覆盖后来的成功写入', async () => {
  const { state, bus } = setup()
  await state.refresh()
  const old = state.view!
  let release!: () => void
  vi.spyOn(bus, 'call').mockImplementationOnce(() => new Promise(resolve => {
    const snapshot = structuredClone(old)
    release = () => resolve(snapshot)
  }))
  const late = state.refresh()
  await state.toggle('a')
  release()
  await late
  expect(state.remaining).toBe(1)
})
