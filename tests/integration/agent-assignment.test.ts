import { test, expect } from 'vitest'
import { local, scope, familyId, draft, pickup } from '../family-agent/local'
import { Draft } from '../../apps/miniprogram/src/pages/task/draft'

test.each([undefined, 'spring'])('授权与重试，普通直接换人、清空和迟到写 %s', async (copyId) => {
  const { bus, policy, enable, op, open, memory } = local()
  await policy()
  expect((await bus.call('assignment.preview', { familyId, draft })).decision).toBe('suggest')
  await enable()
  const x = { ...op(), ...draft, copyId, localItemId: 'new' }
  const { task } = await bus.call('task.create', x)
  expect(task).toMatchObject({ responsibleCaregiverId: 'dad', assignmentSource: 'automatic' })
  expect((await memory()).records).toHaveLength(0)
  const change = { taskId: task.taskId, caregiverId: 'mom', expectedVersion: 1, intent: 'once' as const }
  const [a, b] = await Promise.allSettled(
    ['mom', 'dad'].map((caregiverId) => bus.call('assignment.choose', { ...op(), ...change, caregiverId }))
  )
  expect([a.status, b.status]).toEqual(['fulfilled', 'rejected'])
  expect((await open().call('task.create', { ...x, ...op() })).task.responsibleCaregiverId).toBe('mom')
  const clear = await bus.call('assignment.choose', { ...op(), ...change, caregiverId: null, expectedVersion: 2 })
  expect(clear.task).toMatchObject({ assignmentState: 'unassigned', manualLock: true })
  expect((await bus.call('assignment.preview', { familyId, taskId: task.taskId })).decision).toBe('keep')
  expect((await bus.call('task.create', x)).task.responsibleCaregiverId).toBeUndefined()
})
test('接送只预填，已加入仅本人确认，改标题、清空、撤销均不能绕过', async () => {
  const { rt, bus, op, enable, version, memory } = local()
  await bus.call('caregiver.bindSelf', { ...op(), caregiverId: 'dad', expectedVersion: 1 })
  await bus.call('policy.set', {
    ...version(),
    scope: { ...scope, taskKind: 'pickup', timeBand: 'afternoon' },
    mode: 'fixed',
    caregiverId: 'dad'
  })
  await enable()
  const { task } = await bus.call('task.create', { ...op(), ...pickup, localItemId: 'pickup' })
  expect(task.assignmentState).toBe('proposed')
  expect(task.responsibleCaregiverId).toBeUndefined()
  const input = { taskId: task.taskId, expectedVersion: 1, caregiverId: 'dad' }
  rt.actor = 'mock-grandma'
  for (const offline of [false, true])
    await expect(bus.call('assignment.confirm', { ...op(), ...input, offline })).rejects.toThrow('FORBIDDEN')
  rt.actor = 'mock-owner'
  const confirm = await bus.call('assignment.confirm', { ...op(), ...input, offline: false })
  expect(confirm.task.responsibleCaregiverId).toBe('dad')
  expect((await memory()).records[0].confirmed).toBe(true)
  const edit = { taskId: task.taskId, expectedVersion: 2 }
  await expect(bus.call('assignment.undo', { ...op(), ...edit })).rejects.toThrow('FORBIDDEN')
  await expect(
    bus.call('assignment.choose', { ...op(), ...edit, caregiverId: null, intent: 'once' })
  ).rejects.toThrow('FORBIDDEN')
  await expect(bus.call('task.edit', { ...op(), ...edit, title: '检查校服' })).rejects.toThrow('FORBIDDEN')
})
test('登记称呼需核实，交接中与待重排不得改派', async () => {
  const { store, bus, op } = local()
  const { task } = await bus.call('task.create', { ...op(), ...pickup, caregiverId: 'mom', localItemId: 't' })
  const input = { taskId: task.taskId, expectedVersion: 1, caregiverId: 'mom' }
  await expect(bus.call('assignment.confirm', { ...op(), ...input, offline: false })).rejects.toThrow('FORBIDDEN')
  expect((await bus.call('assignment.confirm', { ...op(), ...input, offline: true })).task.assignmentState).toBe(
    'confirmed'
  )
  for (const patch of [{ handoffId: 'active' }, { handoffId: undefined, assignmentState: 'replan' }]) {
    Object.assign(store.data.tasks[0], patch)
    const x = { taskId: 'a', expectedVersion: 1 }
    await expect(bus.call('assignment.undo', { ...op(), ...x })).rejects.toThrow('FORBIDDEN')
    await expect(
      bus.call('assignment.choose', { ...op(), ...x, caregiverId: null, intent: 'once' })
    ).rejects.toThrow('FORBIDDEN')
  }
})
test('仅管理员授权，跨家同名不同人，领取只算一次，公开投影无私有字段', async () => {
  const { rt, store, bus, policy, enable, op } = local()
  rt.actor = 'mock-grandma'
  await expect(policy()).rejects.toThrow('FORBIDDEN')
  rt.actor = 'mock-owner'
  await policy()
  await enable()
  const card = store.data.cards[0]
  card.sourceId = 'unique'
  card.publicItems = [{ kind: 'item', title: draft.title, date: '2026-12-30', time: '07:00' }]
  const classRef = card.ref
  const claim = () => bus.call('checklist.claim', { ...op(), classRef })
  const { copyId } = await claim()
  const row = () => store.data.tasks.find((t) => t.copyId === copyId)!
  expect(row().responsibleCaregiverId).toBe('dad')
  await bus.call('assignment.undo', { ...op(), taskId: row().taskId, expectedVersion: 1 })
  expect((await claim()).alreadyClaimed).toBe(true)
  expect(row().responsibleCaregiverId).toBeUndefined()
  rt.actor = 'mock-b'
  await expect(claim()).rejects.toThrow('FORBIDDEN')
  expect(JSON.stringify(await bus.call('class.open', { classRef }))).not.toMatch(
    /dad|assigned|caregiver|policy|memory|爸爸/
  )
  await bus.call('checklist.claim', { ...op(), familyId: 'B', classRef })
  expect(store.data.tasks.at(-1)?.responsibleCaregiverId).toBeUndefined()
})
test('手选优先，不可用仅本人设置，原行提示冲突，改时间保留人选', async () => {
  const { bus, policy, enable, op, version, rt } = local()
  await policy()
  await enable()
  await bus.call('caregiver.bindSelf', { ...op(), caregiverId: 'dad', expectedVersion: 1 })
  const at = Date.parse('2026-12-30T07:00:00+08:00')
  const { task } = await new Draft(bus, 'A', rt.today()).submit(draft.title, draft.homeSchedule, {
    caregiverId: 'mom'
  })
  expect(task.responsibleCaregiverId).toBe('mom')
  const manual = await bus.call('task.create', { ...op(), ...draft, caregiverId: 'dad', localItemId: 'manual' })
  await bus.call('availability.set', { ...version(), startAt: at, endAt: at + 3600000 })
  expect((await bus.call('assignment.preview', { familyId, draft })).reason).toBe('UNAVAILABLE')
  const changed = await bus.call('task.edit', {
    ...op(),
    taskId: manual.task.taskId,
    expectedVersion: 1,
    homeSchedule: { ...draft.homeSchedule, time: '07:30' }
  })
  expect(changed.task).toMatchObject({ responsibleCaregiverId: 'dad', assignmentConflict: true })
  rt.actor = 'mock-grandma'
  expect((await bus.call('memory.explain', { familyId })).unavailable).toEqual([])
})
test('新建明确选择待安排时阻止自动填人，已落实接送投影锁定', async () => {
  const { bus, op, policy, enable } = local()
  await policy()
  await enable()
  const { task } = await bus.call('task.create', { ...op(), localItemId: 'clear', ...draft, caregiverId: null })
  expect(task.manualLock).toBe(true)
  expect(task.responsibleCaregiverId).toBeUndefined()
  const ride = await bus.call('task.create', { ...op(), localItemId: 'ride', ...pickup, caregiverId: 'mom' })
  const confirm = await bus.call('assignment.confirm', {
    ...op(),
    taskId: ride.task.taskId,
    expectedVersion: 1,
    caregiverId: 'mom',
    offline: true
  })
  expect(confirm.task.requiresHandoff).toBe(true)
})
test('春游只给活动安排时间，子项不触发穿着规则，公开校服行不带时间或人选', async () => {
  const { bus, store, op, policy, enable } = local()
  await policy()
  await enable()
  const card = store.data.cards[0]
  card.sourceId = 'fresh'
  const classRef = card.ref
  await expect(bus.call('checklist.claim',{...op(),classRef,plans:[{index:2,childId:'child-1',homeSchedule:draft.homeSchedule}]})).rejects.toThrow('INVALID_INPUT')
  const plans = [{ index: 0, childId: 'child-1', homeSchedule: draft.homeSchedule }]
  const { copyId } = await bus.call('checklist.claim', { ...op(), classRef, plans })
  const row = store.data.tasks.find(t=>t.copyId===copyId && t.sourceFacts?.kind==='meeting')
  expect(row).toMatchObject({title:'春游', homeSchedule:draft.homeSchedule})
  expect(row?.responsibleCaregiverId).toBeUndefined()
  expect(row?.checklist?.[0].title).toBe(draft.title)
  expect((await bus.call('class.open', { classRef })).list.items[2]).toEqual({
    kind: 'item',
    title: draft.title,
    date: '2026-12-30'
  })
  expect((await bus.call('checklist.claim', { ...op(), classRef })).copyId).toBe(copyId)
})
test('拒绝外家孩子和重复行号，单纯截止时间不能触发自动安排', async () => {
  const { bus, store, op, policy, enable } = local()
  await policy()
  await enable()
  const card = store.data.cards[0]
  card.sourceId = 'fresh'
  card.publicItems = [{ kind: 'deadline', date: '2026-12-30', title: '穿校服', time: '07:00' }]
  const classRef = card.ref
  await expect(
    bus.call('checklist.claim', { ...op(), classRef, plans: [{ index: 0, childId: 'demo-child-1' }] })
  ).rejects.toThrow('FORBIDDEN')
  const plan = { index: 0, childId: 'child-1' }
  await expect(bus.call('checklist.claim', { ...op(), classRef, plans: [plan, plan] })).rejects.toThrow(
    'INVALID_INPUT'
  )
  await bus.call('checklist.claim', { ...op(), classRef })
  expect(store.data.tasks.at(-1)?.responsibleCaregiverId).toBeUndefined()
})
test('停用期间与清除后的延迟新增不能写入旧记忆', async () => {
  const { bus, rt, op, version, memory } = local()
  rt.delay = 40
  const delayed = bus.call('task.create', { ...op(), ...draft, localItemId: 'late', caregiverId: 'dad' })
  rt.delay = 0
  await bus.call('memory.forget', version())
  await delayed
  expect((await memory()).records).toEqual([])
})
test('临时换掉建议人不会变成下一次的首选', async () => {
  const { bus, op, memory } = local()
  await bus.call('task.create', { ...op(), ...draft, localItemId: 'pick', caregiverId: 'dad' })
  await bus.call('task.create', { ...op(), ...draft, localItemId: 'once', caregiverId: 'mom', intent: 'once' })
  expect((await memory()).records.map((r) => r.caregiverId)).toEqual(['dad'])
})
test('Agent 计算异常时新增和领取只保留待办，身份拒绝不可降级', async () => {
  const { bus, store, op, rt } = local()
  const broken = {
    firstAssignment() {
      throw new Error('failed')
    },
    onChange() {}
  }
  const { createSchedule } = await import('../../apps/miniprogram/src/services/mock/schedule')
  const offline = createSchedule(rt, [], broken, undefined, store)
  const { task } = await offline.call('task.create', { ...op(), ...draft, localItemId: 'x', caregiverId: 'dad' })
  expect(task.responsibleCaregiverId).toBe('dad')
  store.data.cards[0].sourceId = 'fresh'
  const { copyId } = await offline.call('checklist.claim', { ...op(), classRef: 'class-spring' })
  const joined=store.data.tasks.filter(t=>t.copyId===copyId)
  expect(joined).toHaveLength(2)
  expect(joined.flatMap(t=>t.checklist??[])).toHaveLength(2)
  rt.actor = 'mock-b'
  await expect(bus.call('assignment.preview', { familyId, draft })).rejects.toThrow('FORBIDDEN')
})
test('同一次手选确认后调整备注不应删除已确认依据，手动改为接送不能冒充已落实', async () => {
  const { bus, op, memory } = local()
  const { task } = await bus.call('task.create', { ...op(), ...draft, localItemId: 'x', caregiverId: 'dad' })
  await bus.call('task.edit', { ...op(), taskId: task.taskId, expectedVersion: 1, title: '穿运动校服和运动鞋' })
  expect((await memory()).records).toHaveLength(1)
  await expect(
    bus.call('task.edit', { ...op(), taskId: task.taskId, expectedVersion: 2, title: '接孩子' })
  ).rejects.toThrow('FORBIDDEN')
})

test('发送回执不是送学，表达不清的接送不形成方向性习惯', async () => {
  const { bus, op, memory } = local()
  const { task } = await bus.call('task.create', {
    ...op(),
    ...draft,
    title: '发送家长回执',
    localItemId: 'send',
    caregiverId: 'dad'
  })
  expect(task.responsibleCaregiverId).toBe('dad')
  const mixed = await bus.call('task.create', {
    ...op(),
    ...draft,
    title: '接送孩子',
    localItemId: 'both',
    caregiverId: 'dad'
  })
  expect(mixed.task.responsibleCaregiverId).toBeUndefined()
  expect((await memory()).records.map((r) => r.scope.taskKind)).toEqual(['receipt'])
})
