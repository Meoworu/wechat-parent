import { test, expect } from 'vitest'
import { local, draft, scope, familyId, pickup } from '../family-agent/local'

test('普通成员只能纠正本人，跨家不能看，重放不会复活', async () => {
  const { bus, rt, version, memory, op, open, store } = local()
  store.data.rosters.A.caregivers[1].memberRef = 'mock-grandma'
  for (const caregiverId of ['dad', 'mom'])
    await bus.call('task.create', { ...op(), ...draft, caregiverId, localItemId: caregiverId })
  rt.actor = 'mock-grandma'
  const [dad, mom] = (await memory()).records
  await expect(bus.call('memory.correct', { ...version(), taskId: dad.taskId })).rejects.toThrow('FORBIDDEN')
  await expect(bus.call('memory.forget', version())).rejects.toThrow('FORBIDDEN')
  const input = { ...version(), taskId: mom.taskId }
  await bus.call('memory.correct', input)
  await bus.call('memory.correct', input)
  expect((await open().call('memory.explain', { familyId })).records).toHaveLength(1)
  rt.actor = 'mock-b'
  await expect(memory()).rejects.toThrow('FORBIDDEN')
})
test('清除与延迟提交竞争，重开及旧选择都不能恢复，打卡和本人日历保留', async () => {
  const { bus, rt, op, policy, enable, version, open, memory } = local()
  await policy()
  await enable()
  await bus.call('caregiver.bindSelf', { ...op(), caregiverId: 'dad', expectedVersion: 1 })
  const startAt = rt.now().getTime() + 10000
  await bus.call('availability.set', { ...version(), startAt, endAt: startAt + 5000 })
  const x = { ...op(), ...draft, caregiverId: 'mom', localItemId: 't' }
  const { task } = await bus.call('task.create', x)
  await bus.call('task.setDone', { ...op(), taskId: task.taskId, expectedVersion: 0, done: true })
  const unassigned = await bus.call('task.create', { ...op(), ...pickup, localItemId: 'p' })
  const choose = {
    ...op(),
    taskId: unassigned.task.taskId,
    expectedVersion: 1,
    caregiverId: 'mom',
    intent: 'firstChoice' as const
  }
  rt.delay = 60
  const delayed = bus.call('assignment.choose', choose)
  rt.delay = 0
  await bus.call('memory.forget', version())
  await expect(delayed).rejects.toThrow('STALE_VERSION')
  expect((await open().call('task.create', x)).task.done).toBe(true)
  expect(await memory()).toMatchObject({ autoEnabled: false, records: [], policies: [] })
  expect((await memory()).unavailable).toHaveLength(1)
  await expect(open().call('assignment.choose', choose)).rejects.toThrow('STALE_VERSION')
})
test('只忘一个范围，暂停不补录，关闭 Agent 不影响选择和打卡', async () => {
  const { bus, op, version, rt, policy, memory } = local()
  await policy()
  for (const [i, d] of [draft, pickup].entries())
    await bus.call('task.create', { ...op(), ...d, localItemId: 'id' + i, caregiverId: 'mom' })
  await bus.call('memory.forget', { ...version(), scope })
  expect((await memory()).policies).toEqual([])
  await bus.call('settings.update', { ...version(), learningPaused: true })
  await bus.call('task.create', { ...op(), ...draft, localItemId: 'skip', caregiverId: 'dad' })
  await bus.call('settings.update', { ...version(), learningPaused: false })
  rt.agentAvailable = false
  const { task } = await bus.call('task.create', { ...op(), ...draft, localItemId: 'offline', caregiverId: 'dad' })
  expect(task.responsibleCaregiverId).toBe('dad')
  await bus.call('task.setDone', { ...op(), taskId: task.taskId, expectedVersion: 0, done: true })
  expect((await memory()).records).toHaveLength(1)
})
test('改名保留，移除清理，新人同名不继承', async () => {
  const { bus, policy, enable, op, memory } = local()
  await policy()
  await enable()
  await bus.call('task.create', { ...op(), ...draft, localItemId: 't', caregiverId: 'dad' })
  await bus.call('caregiver.save', { ...op(), caregiverId: 'dad', expectedVersion: 1, label: '叔叔' })
  expect((await bus.call('assignment.preview', { familyId, draft })).label).toBe('叔叔')
  await bus.call('caregiver.remove', { ...op(), caregiverId: 'dad', expectedVersion: 2 })
  await bus.call('caregiver.save', { ...op(), label: '叔叔', expectedVersion: 0 })
  expect(await memory()).toMatchObject({ policies: [], records: [] })
  expect((await bus.call('assignment.preview', { familyId, draft })).decision).toBe('none')
})
test('已绑定成员退出后即使原账号重新加入也不复用旧授权', async () => {
  const { store, bus, policy, enable, memory, rt } = local()
  store.data.rosters.A.caregivers[0].memberRef = 'mock-grandma'
  await policy()
  await enable()
  const member = rt.memberships.find((x) => x.actorId === 'mock-grandma')!
  member.state = 'removed'
  expect((await bus.call('assignment.preview', { familyId, draft })).decision).toBe('none')
  member.membershipGeneration++
  member.state = 'active'
  expect((await memory()).policies).toEqual([])
})
test('只改本次不覆盖设置，长期更正默认为建议', async () => {
  const { bus, op, version, policy, enable, memory } = local()
  await policy()
  await enable()
  const { task } = await bus.call('task.create', { ...op(), ...draft, localItemId: 'one' })
  await bus.call('assignment.choose', {
    ...op(),
    taskId: task.taskId,
    expectedVersion: 1,
    caregiverId: 'mom',
    intent: 'once'
  })
  expect((await memory()).records).toEqual([])
  expect((await bus.call('assignment.preview', { familyId, draft })).responsibleCaregiverId).toBe('dad')
  await bus.call('policy.set', { ...version(), scope, mode: 'suggest', caregiverId: 'mom' })
  expect(await bus.call('assignment.preview', { familyId, draft })).toMatchObject({
    decision: 'suggest',
    label: '妈妈'
  })
})

test('绑定账号替换时，即使成员代次相同也不能沿用旧设置', async () => {
  const { bus, store, policy, enable } = local()
  store.data.rosters.A.caregivers[0].memberRef = 'mock-grandma'
  await policy()
  await enable()
  store.data.rosters.A.caregivers[0].memberRef = 'mock-owner'
  expect((await bus.call('assignment.preview', { familyId, draft })).decision).toBe('none')
})
test('忘记后保留已安排人选，隐藏清除掉的规则依据', async () => {
  const { bus, policy, enable, op, version } = local()
  await policy()
  await enable()
  const input = { ...op(), ...draft, localItemId: 'assigned' }
  await bus.call('task.create', input)
  await bus.call('memory.forget', { ...version(), scope })
  const { task } = await bus.call('task.create', input)
  expect(task.responsibleCaregiverId).toBe('dad')
  expect(task.assignmentSource).toBeUndefined()
})
