import { expect, test } from 'vitest'
import { observe, type Observation } from '../../packages/family-agent/src/observations'
import { history } from '../../packages/family-agent/src/history'
import { clock } from '../../packages/family-agent/src/fixtures'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule, spring } from '../../apps/miniprogram/src/services/mock/schedule'
import { Store, initialData } from '../../apps/miniprogram/src/services/mock/store'

const scope = {
  familyId: 'A',
  childId: 'one',
  taskKind: 'pickup',
  dayKind: 'weekday',
  timeBand: 'afternoon'
} as const
const base = {
  familyId: 'A',
  scope,
  epoch: 1,
  scopeEpoch: 1,
  assignmentVersion: 1,
  observedAt: clock.now,
  source: 'confirm' as const
}
const three = ['g', 'd', 'g'].reduce<Observation[]>(
  (rows, caregiverId, i) => observe(rows, { ...base, taskId: String(i), caregiverId }),
  []
)
test('按任务去重，先排序再找三连，30 天到期，代次独立', () => {
  const read = (rows: Observation[]) => history(rows, scope, 1, 1, clock.now)
  expect(read(three)).toMatchObject({ latest: 'g', streak: false })
  const event = { ...base, caregiverId: 'g', taskId: '1', assignmentVersion: 2 }
  const corrected = observe(three, event)
  expect(read(observe(corrected, event)).streak).toBe(true)
  expect(corrected).toHaveLength(3)
  for (const source of ['temporary', 'undo', 'reject'] as const)
    expect(read(observe(corrected, { ...event, assignmentVersion: 3, source })).streak).toBe(false)
  expect(history(three, scope, 1, 2, clock.now).latest).toBeUndefined()
  expect(history(three, scope, 1, 1, clock.now + 30 * 86400000).latest).toBeUndefined()
  expect(read(observe([], { ...event, source: 'automatic' })).latest).toBeUndefined()
  expect(read(observe([], { ...event, source: 'select' }))).toMatchObject({ latest: 'g', confirmedCount: 0 })
})
test('第一次手选，重开后给出上次人选，代打卡不学习，接送未确认不计数', async () => {
  const rt = new Runtime(),
    store = new Store(initialData(spring()))
  const create = () => createSchedule(rt, [], undefined, undefined, store)
  const familyId = 'A',
    homeSchedule = { date: '2026-12-30', precision: 'minute' as const, time: '16:30' }
  const draft = { title: '接大宝放学', homeSchedule }
  const bus = create()
  const { task } = await bus.call('task.create', {
    familyId,
    ...draft,
    localItemId: '1',
    operationId: '1',
    caregiverId: 'dad'
  })
  rt.actor = 'mock-grandma'
  await bus.call('task.setDone', {
    familyId,
    taskId: task.taskId,
    operationId: '2',
    expectedVersion: 0,
    done: true
  })
  const again = create()
  expect(await again.call('assignment.preview', { familyId, draft })).toMatchObject({
    reason: 'LAST_SELECTED',
    label: '爸爸',
    confirmedCount: 0
  })
  expect(
    await again.call('assignment.preview', { familyId, draft: { ...draft, title: '送大宝上学' } })
  ).toMatchObject({ decision: 'none' })
  expect((await again.call('memory.explain', { familyId })).records).toHaveLength(1)
  expect(JSON.stringify(store.data.agents)).not.toContain(draft.title)
})
test('接送手选永远只是线索，不能经普通手选写成确认', () => {
  const rows = observe([], { ...base, source: 'manual', taskId: 'm', caregiverId: 'dad' })
  expect(history(rows, scope, 1, 1, clock.now).confirmedCount).toBe(0)
})
