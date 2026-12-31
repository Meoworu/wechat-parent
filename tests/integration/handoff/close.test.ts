import { expect, test, vi } from 'vitest'
import { scene, op, target, take, respond, decision, membership, type Scene } from './local'
const report = (s: Scene, ref: string, person = s.u) =>
  person.call('help.complete', { ref, expectedVersion: 1, operationId: op() })
const revoke = (s: Scene) => ({
  familyId: 'D',
  requestId: s.task().handoffId!,
  operationId: op(),
  expectedVersion: 2
})
const done = (s: Scene, done = true) =>
  s.admin.call('task.setDone', { ...target, expectedVersion: s.task().doneVersion, done, operationId: op() })
async function blocked(s: Scene, ref: string) {
  for (const action of ['help.open', 'help.detail'] as const)
    await expect(s.u.call(action, { ref })).rejects.toThrow('LINK_UNAVAILABLE')
  await expect(report(s, ref)).rejects.toThrow('LINK_UNAVAILABLE')
  await expect(s.u.call('help.quit', { ref, operationId: op(), expectedVersion: 2 })).rejects.toThrow()
}
test.each([true, false])('003-08 完成只写一次、撤销不恢复，家人先提交 %s', async (first) => {
  const onChange = vi.fn()
  const s = scene({ firstAssignment: () => ({}), onChange })
  const ref = await take(s)
  await Promise.allSettled(first ? [done(s), report(s, ref)] : [report(s, ref), done(s)])
  expect(s.task()).toMatchObject({ done: true, doneVersion: 1 })
  expect(onChange.mock.calls.filter((args) => args[1] === 'completed')).toHaveLength(1)
  await done(s, false)
  await blocked(s, ref)
  expect(s.task()).toMatchObject({ done: false, doneVersion: 2, assignmentState: 'replan' })
  expect(s.reminder()).toBe('cancelled')
})
test('003-10 改时间未接手保留原安排，旧确认失败', async () => {
  const s = scene(),
    ref = await s.share(),
    x = decision(s, (await respond(s.u, ref)).mine!)
  await s.mom.call('task.edit', {
    ...target,
    expectedVersion: s.task().version,
    operationId: op(),
    homeSchedule: { date: '2026-12-30', time: '17:20', precision: 'minute' }
  })
  await expect(s.admin.call('help.confirm', x)).rejects.toThrow()
  expect(s.task().handoffId).toBeUndefined()
  expect(s.task().responsibleCaregiverId).toBe('D-gran')
})
test.each([
  '003-13 revoke',
  '003-14 quit',
  '003-15 expired',
  '003-16 place',
  '003-17 creator',
  'title',
  'child',
  'identity',
  'join-leave',
  'time'
])('%s 后原任务待重新安排、旧授权不能读写', async (action) => {
  const s = scene()
  if (action === '003-16 place')
    Object.assign(s.task(), {
      copyId: 'copy',
      sourceItemId: 'item',
      sourceFacts: { kind: 'meeting', place: '西门' }
    })
  const ref = await take(s)
  switch (action) {
    case '003-13 revoke':
      await s.mom.call('help.revoke', revoke(s))
      break
    case '003-14 quit':
      await s.u.call('help.quit', { ref, expectedVersion: 2, operationId: op() })
      break
    case '003-15 expired':
      s.clock('2026-12-31T00:00:00')
      break
    case '003-16 place':
      s.task().sourceFacts!.place = '北门'
      s.task().detailsVersion!++
      break
    case '003-17 creator':
      membership(s, s.mom, false)
      break
    case 'identity':
      membership(s, s.u, true)
      break
    case 'join-leave':
      membership(s, s.u, true)
      membership(s, s.u, false)
      break
    case 'child':
      await s.admin.call('child.remove', {
        familyId: 'D',
        childId: 'help-child',
        expectedVersion: 1,
        operationId: op()
      })
      break
    default:
      await s.mom.call('task.edit', {
        ...target,
        expectedVersion: s.task().version,
        operationId: op(),
        ...(action === 'title'
          ? { title: '改到北门接大宝' }
          : { homeSchedule: { date: '2026-12-30', precision: 'minute' as const, time: '17:20' } })
      })
  }
  await blocked(s, ref)
  expect(s.task()).toMatchObject({ assignmentState: 'replan', done: false })
  expect(s.task().responsibleCaregiverId).toBeUndefined()
  expect(s.task().handoffId).toBeUndefined()
  expect(s.store.data.help!.instructions).toHaveLength(0)
  expect(s.reminder()).toBe('cancelled')
})
test('003-18 / 003-25 二次交接不复活，迟到的收回和完成不能覆盖爸爸', async () => {
  const s = scene(),
    ref = await take(s),
    old = revoke(s)
  await s.admin.call('help.revoke', old)
  expect(s.task().assignmentState).toBe('replan')
  const next = await s.share()
  expect(next).not.toBe(ref)
  const x = decision(s, (await respond(s.dad, next)).mine!)
  expect(x.requestId).not.toBe(old.requestId)
  expect(s.task().assignmentState).toBe('replan')
  await s.mom.call('help.confirm', x)
  const before = { ...s.task() }
  await expect(s.mom.call('help.revoke', { ...old, operationId: op() })).rejects.toThrow()
  await s.admin.call('help.revoke', old)
  await blocked(s, ref)
  expect(s.task()).toEqual(before)
  expect(s.task()).toMatchObject({ done: false, responsibleCaregiverId: 'D-dad' })
  expect(s.store.data.tasks).toHaveLength(1)
})
test('003-19 只有本人可回报，完成只作废这一条观察', async () => {
  const s = scene()
  const scope = {
    childId: 'help-child',
    taskKind: 'pickup',
    dayKind: 'weekday',
    timeBand: 'afternoon'
  } as const
  const row = { scope, caregiverId: 'D-gran', confirmed: true, observedAt: s.mom.rt.now().getTime() }
  s.store.data.agents = {
    D: {
      autoEnabled: true,
      learningPaused: false,
      unavailable: [],
      policies: [{ scope, mode: 'fixed', caregiverId: 'D-gran' }],
      records: ['ride', 'other'].map((taskId) => ({ ...row, taskId }))
    }
  }
  const ref = await take(s)
  await expect(report(s, ref, s.v)).rejects.toThrow()
  await expect(report(s, ref, s.mom)).rejects.toThrow()
  await expect(s.dad.call('help.revoke', revoke(s))).rejects.toThrow()
  await report(s, ref)
  await blocked(s, ref)
  expect(s.task().done).toBe(true)
  expect(s.store.data.agents.D.records.map((r) => r.taskId)).toEqual(['other'])
  expect(s.store.data.agents.D.policies[0].caregiverId).toBe('D-gran')
  const { task } = await s.mom.call('task.create', {
    familyId: 'D',
    title: '接大宝放学',
    childId: 'help-child',
    localItemId: op(),
    operationId: op(),
    homeSchedule: { precision: 'minute', date: '2026-12-31', time: '16:30' }
  })
  expect(task.plannedCaregiverId).toBe('D-gran')
})
test('003-23 接手后禁止重发、新发、改派，原授权保留', async () => {
  const s = scene(),
    p = await s.prepare(),
    ref = await take(s)
  await expect(s.activate(p)).rejects.toThrow('ALREADY_TAKEN')
  await expect(s.share()).rejects.toThrow('ALREADY_TAKEN')
  await expect(
    s.mom.call('assignment.choose', {
      ...target,
      operationId: op(),
      expectedVersion: s.task().version,
      intent: 'once',
      caregiverId: 'D-dad'
    })
  ).rejects.toThrow()
  expect((await s.u.call('help.detail', { ref })).status).toBe('taken')
  expect(s.store.data.help?.requests).toHaveLength(1)
})
test('003-24 收回丢回复，原号核对后另发，过期不恢复原分工', async () => {
  const s = scene(),
    ref = await take(s),
    x = revoke(s)
  s.mom.rt.nextWrite = 'loseReply'
  await expect(s.mom.call('help.revoke', x)).rejects.toThrow('CHECK_STATUS')
  await expect(s.share()).rejects.toThrow('CHECK_STATUS')
  expect(await s.mom.call('help.status', { ...target, operationId: x.operationId })).toMatchObject({
    recorded: true,
    state: 'idle'
  })
  await s.share()
  s.clock('2026-12-30T16:30:00')
  expect((await s.view()).assignmentState).toBe('replan')
  expect(s.task().handoffId).toBeUndefined()
  await blocked(s, ref)
  expect(s.reminder()).toBe('cancelled')
})
test('家内接手后发起人离家仍可办理，接手人移除立即失效', async () => {
  const s = scene(),
    ref = await take(s, s.dad)
  membership(s, s.mom, false)
  expect((await s.dad.call('help.detail', { ref })).status).toBe('member')
  membership(s, s.dad, false)
  membership(s, s.dad, true)
  await expect(s.dad.call('help.detail', { ref })).rejects.toThrow()
  expect((await s.view()).assignmentState).toBe('replan')
})
test('撤销待接手或发起人退出保留原安排，办理提前截止，旧页断网期间不能回报', async () => {
  for (const remove of [false, true]) {
    const s = scene(),
      ref = await s.share()
    if (remove) membership(s, s.mom, false)
    else await s.mom.call('help.revoke', { ...revoke(s), expectedVersion: 1 })
    await blocked(s, ref)
    expect(s.task().responsibleCaregiverId).toBe('D-gran')
    expect(s.reminder()).toBe('scheduled')
  }
  const s = scene(),
    { ref } = await s.activate(
      await s.prepare(s.mom, { accessUntil: Date.parse('2026-12-30T17:00:00+08:00') })
    )
  await s.admin.call('help.confirm', decision(s, (await respond(s.u, ref)).mine!))
  s.u.rt.online = false
  await expect(report(s, ref)).rejects.toThrow('OFFLINE')
  s.u.rt.online = true
  s.clock('2026-12-30T17:00:00')
  await blocked(s, ref)
})
test('已有新安排时仅关闭旧请求', async () => {
  const s = scene(),
    ref = await take(s)
  Object.assign(s.task(), {
    responsibleCaregiverId: 'D-dad',
    assignmentVersion: 3,
    assignmentSource: 'manual'
  })
  await blocked(s, ref)
  expect(s.task()).toMatchObject({ responsibleCaregiverId: 'D-dad', assignmentState: 'confirmed' })
})
test('本家接手后可从任务退出，重发卡和原卡同时失效', async () => {
  const s = scene(),
    a = await s.share(),
    b = await s.share()
  const x = decision(s, (await respond(s.dad, b)).mine!)
  await s.admin.call('help.confirm', x)
  await expect(s.u.call('help.complete', { ref: a, expectedVersion: 1, operationId: op() })).rejects.toThrow()
  await s.dad.call('help.quit', { ...target, requestId: x.requestId, operationId: op(), expectedVersion: 2 })
  await blocked(s, a)
  await blocked(s, b)
  expect(s.task().assignmentState).toBe('replan')
})
test('丢回复后不能重复完成，状态只限原账号和原卡', async () => {
  const s = scene(),
    ref = await take(s),
    operationId = op()
  const input = { ref, operationId, expectedVersion: 1 }
  s.u.rt.nextWrite = 'loseReply'
  await expect(s.u.call('help.complete', input)).rejects.toThrow('CHECK_STATUS')
  expect(await s.u.call('help.status', { ref, operationId })).toEqual({ state: 'ended', recorded: true })
  expect(await s.v.call('help.status', { ref, operationId })).toEqual({ state: 'ended', recorded: false })
  await expect(s.u.call('help.complete', input)).rejects.toThrow('LINK_UNAVAILABLE')
  expect(s.task().doneVersion).toBe(1)
})
test('接手后回报与撤销竞争，迟到回报失败', async () => {
  const s = scene(),
    ref = await take(s)
  s.u.rt.delay = 30
  const pending = report(s, ref)
  await s.admin.call('help.revoke', revoke(s))
  await expect(pending).rejects.toThrow('LINK_UNAVAILABLE')
  expect(s.task().done).toBe(false)
})
