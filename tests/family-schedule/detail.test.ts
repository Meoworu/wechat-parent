import { expect, test } from 'vitest'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'
import { Draft } from '../../apps/miniprogram/src/pages/task/draft'

test('默认本家当天，空白标题拒绝，失败重试与丢响应均沿用原标识', async () => {
  const runtime = new Runtime()
  const bus = createSchedule(runtime, [])
  const draft = new Draft(bus, 'A', runtime.today())
  await expect(draft.submit('   ',draft.plan)).rejects.toThrow('INVALID_INPUT')
  runtime.nextWrite = 'fail'
  await expect(draft.submit('带水壶', draft.plan)).rejects.toThrow('OFFLINE')
  runtime.nextWrite = 'loseReply'
  const response = await draft.submit('带水壶', draft.plan)
  expect(response.task.homeSchedule).toEqual({ date: runtime.today(), precision: 'day' })
  expect((await draft.submit('带水壶',draft.plan)).task.taskId).toBe(response.task.taskId)
  const view = await bus.call('schedule.list', { familyId: 'A' })
  expect(view).toMatchObject({ remaining: 1 })
})
