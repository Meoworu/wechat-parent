import { expect, test, vi } from 'vitest'
import cases from '../../specs/001-family-schedule/contracts/cases.json'
import { scanDue } from '../../apps/miniprogram/src/services/mock/collaboration'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule, spring } from '../../apps/miniprogram/src/services/mock/schedule'
import { Store, initialData } from '../../apps/miniprogram/src/services/mock/store'
import { scene, op, take, respond, decision } from '../integration/handoff/local'

const familyId = 'A',
  target = { familyId, taskId: 'a' }
const fireAt = Date.parse('2026-12-29T20:30:00+08:00')
const enable = {
  ...target,
  operationId: 'enable',
  expectedVersion: 1,
  generation: 0,
  fireAt,
  templateKey: 'once',
  authorization: 'accepted'
} as const
async function setup(bind = true) {
  const store = new Store(initialData(spring()))
  const rt = new Runtime(),
    other = new Runtime()
  other.actor = 'mock-b'
  let now = fireAt - 3600000
  rt.now = other.now = () => new Date(now)
  const owner = createSchedule(rt, [], undefined, undefined, store)
  const user = createSchedule(other, [], undefined, undefined, store)
  if (bind) {
    const { inviteRef } = await owner.call('invite.create', {
      familyId,
      operationId: 'create',
      caregiverId: 'mom',
      expectedVersion: 1
    })
    await user.call('invite.accept', {
      inviteRef,
      displayName: '小晴',
      operationId: 'join',
      expectedVersion: 1
    })
    await user.call('family.select', { familyId, operationId: 'select' })
  }
  const send = vi.fn(async () => 'accepted' as const)
  const scan = () => scanDue(store, rt, send)
  const done = (value = true) =>
    owner.call('task.setDone', { ...target, done: value, expectedVersion: value ? 0 : 1, operationId: op() })
  const disable = () =>
    user.call('reminder.disable', { ...target, generation: 1, expectedVersion: 1, operationId: op() })
  return {
    owner,
    user,
    rt,
    other,
    store,
    send,
    scan,
    done,
    disable,
    advance: (ms = 0) => {
      now = fireAt + ms
    }
  }
}
for (const c of cases.filter((c) => c.input.reminder)) {
  const scenario = c.input.reminder!
  test(c.id + ' ' + scenario, async () => {
    const { owner, user, store, scan, advance, done, disable, send } = await setup(scenario !== 'label-only')
    if (scenario === 'label-only')
      await expect(owner.call('reminder.enable', enable)).rejects.toThrow('FORBIDDEN')
    else if (scenario === 'denied')
      expect((await user.call('reminder.enable', { ...enable, authorization: 'denied' })).state).toBe(
        'denied'
      )
    else {
      await expect(owner.call('reminder.enable', enable)).rejects.toThrow('FORBIDDEN')
      await user.call('reminder.enable', enable)
      await user.call('reminder.enable', enable)
      expect(store.data.reminders).toHaveLength(1)
      if (scenario === 'done') {
        await done()
        await done(false)
      }
      if (scenario === 'disabled') await disable()
      if (scenario === 'reassigned')
        await owner.call('assignment.choose', {
          ...target,
          caregiverId: 'dad',
          expectedVersion: 1,
          intent: 'once',
          operationId: op()
        })
      if (scenario === 'removed')
        await owner.call('member.remove', {
          familyId,
          caregiverId: 'mom',
          expectedVersion: 2,
          operationId: op()
        })
      if (scenario !== 'authorized') expect(store.data.reminders![0].state).toBe('cancelled')
    }
    advance()
    await Promise.all(Array.from({ length: c.input.scans! }, scan))
    expect(send).toHaveBeenCalledTimes(c.expect.sends!)
    if (c.expect.sends) expect(store.data.reminders![0].state).toBe('accepted')
  })
}
test('改期、过时、未来越界、缺模板和未授权，不得发送', async () => {
  const { owner, user, rt, scan, advance, store, send } = await setup()
  for (const at of [fireAt - 3600000, fireAt + 1800001])
    await expect(user.call('reminder.enable', { ...enable, fireAt: at })).rejects.toThrow()
  rt.templateAvailable = false
  expect((await owner.call('session.open', {})).role).toBe('owner')
  expect(
    (await user.call('reminder.enable', { ...enable, authorization: 'unknown', operationId: op() })).state
  ).toBe('unauthorized')
  await user.call('reminder.enable', enable)
  await owner.call('task.edit', {
    ...target,
    operationId: op(),
    expectedVersion: 1,
    homeSchedule: { date: '2026-12-30', precision: 'minute', time: '16:30' }
  })
  expect(store.data.reminders![0].state).toBe('cancelled')
  advance()
  await scan()
  expect(send).not.toHaveBeenCalled()
})
test('模板缺失、旧代次和同号换参均不消费授权，丢回复按状态恢复', async () => {
  const { user, other, store, disable } = await setup()
  other.templateAvailable = false
  expect((await user.call('reminder.options', target)).state).toBe('missing')
  expect((await user.call('reminder.enable', { ...enable, operationId: op() })).state).toBe('missing')
  other.templateAvailable = true
  other.nextWrite = 'loseReply'
  await expect(user.call('reminder.enable', enable)).rejects.toThrow('CHECK_STATUS')
  expect((await user.call('reminder.options', target)).state).toBe('scheduled')
  await expect(user.call('reminder.enable', { ...enable, fireAt: fireAt - 1 })).rejects.toThrow(
    'IDEMPOTENCY_CONFLICT'
  )
  await disable()
  await expect(user.call('reminder.enable', { ...enable, operationId: op() })).rejects.toThrow(
    'STALE_VERSION'
  )
  expect((await user.call('reminder.enable', enable)).state).toBe('cancelled')
  expect(store.data.reminders).toHaveLength(1)
})
test('关闭后模板下线不再提示可以开启，恢复模板后保留关闭状态', async () => {
  const { user, other, disable } = await setup()
  await user.call('reminder.enable', enable)
  await disable()
  other.templateAvailable = false
  expect((await user.call('reminder.options', target)).state).toBe('missing')
  other.templateAvailable = true
  expect((await user.call('reminder.options', target)).state).toBe('cancelled')
})
test.each(['unknown', 'failed', 'late', 'revoked'] as const)('重复扫描与发送窗口 %s', async (mode) => {
  const { user, rt, store, advance, disable } = await setup()
  await user.call('reminder.enable', enable)
  advance(mode === 'late' ? 3600000 : 0)
  const send = vi.fn(async () => {
    if (mode === 'unknown') throw Error()
    return 'failed' as const
  })
  const run = () => scanDue(store, rt, send)
  const pending = run()
  if (mode === 'revoked') await disable()
  await pending
  await run()
  const cancelled = mode === 'late' || mode === 'revoked'
  expect(send).toHaveBeenCalledTimes(cancelled ? 0 : 1)
  expect(store.data.reminders![0].state).toBe(cancelled ? 'cancelled' : mode)
})
test.each([true, false])('真实模拟邀请联动 003，外部旧响应或已接手授权不能转为家内权限 %s', async (taken) => {
  const s = scene()
  const ref = taken ? await take(s) : await s.share()
  const choice = taken ? null : decision(s, (await respond(s.u, ref)).mine!)
  const familyId = 'D'
  const roster = await s.admin.call('caregiver.save', {
    familyId,
    label: '亲属',
    operationId: op(),
    expectedVersion: 0
  })
  const { inviteRef } = await s.admin.call('invite.create', {
    familyId,
    caregiverId: roster.caregivers.at(-1)!.caregiverId,
    expectedVersion: 1,
    operationId: op()
  })
  await s.u.call('invite.accept', { inviteRef, displayName: '小晴', operationId: op(), expectedVersion: 1 })
  if (choice) await expect(s.admin.call('help.confirm', choice)).rejects.toThrow()
  else expect(s.task().assignmentState).toBe('replan')
})
test('通过成员管理移除发起人，外部授权收回，已确认家内接手保留', async () => {
  for (const inside of [false, true]) {
    const s = scene()
    await take(s, inside ? s.dad : s.u)
    await s.admin.call('member.remove', {
      familyId: 'D',
      caregiverId: 'D-mom',
      operationId: op(),
      expectedVersion: 1
    })
    if (inside) expect(s.task().responsibleCaregiverId).toBe('D-dad')
    else {
      expect(s.task().assignmentState).toBe('replan')
      expect(s.store.data.help!.grants[0].state).toBe('ended')
    }
  }
})
test('发送已交给平台时，晚到的撤销和重复扫描不会再发送或改写未知结果', async () => {
  const { rt, store, user, advance, disable } = await setup()
  await user.call('reminder.enable', enable)
  advance()
  const send = vi.fn(async () => {
    await disable()
    return 'unknown' as const
  })
  await scanDue(store, rt, send)
  await scanDue(store, rt, send)
  expect(send).toHaveBeenCalledOnce()
  expect(store.data.reminders![0].state).toBe('unknown')
})
test('改期后旧代次不能关闭重新授权的新提醒，提前时间过期不能补发', async () => {
  const { owner, user, advance, scan, send } = await setup()
  await user.call('reminder.enable', enable)
  await owner.call('task.edit', {
    ...target,
    operationId: op(),
    expectedVersion: 1,
    homeSchedule: { date: '2026-12-30', precision: 'minute', time: '16:30' }
  })
  const enabled = await user.call('reminder.enable', {
    ...enable,
    expectedVersion: 2,
    operationId: op(),
    generation: 1,
    fireAt: fireAt + 1000
  })
  expect(enabled.generation).toBe(2)
  await expect(
    user.call('reminder.disable', { ...target, generation: 1, expectedVersion: 2, operationId: op() })
  ).rejects.toThrow('STALE_VERSION')
  advance(61000)
  await scan()
  expect(send).not.toHaveBeenCalled()
})
