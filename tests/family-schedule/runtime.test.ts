import { expect, test } from 'vitest'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'

test('时间按上海跨日，切换账号重新授权，断网与单次故障隔离', async () => {
  const runtime = new Runtime()
  expect(runtime.today()).toBe('2026-12-29')
  runtime.advanceDay()
  expect(runtime.today()).toBe('2026-12-30')
  expect(() => runtime.session('B')).toThrow('FORBIDDEN')
  runtime.actor = 'mock-grandma'
  expect(runtime.session().role).toBe('member')
  runtime.actor = 'mock-b'
  expect(runtime.session().familyId).toBe('B')
  runtime.online = false
  await expect(runtime.run(() => 1)).rejects.toThrow('OFFLINE')
  runtime.online = true
  runtime.nextWrite = 'fail'
  await expect(runtime.run(() => 1, true)).rejects.toThrow('OFFLINE')
  await expect(runtime.run(() => 1, true)).resolves.toBe(1)
})

import { household } from './identity-fixtures'
import { pageScope } from '../../apps/miniprogram/src/services/session'
import { operationFor } from '../../apps/miniprogram/src/services/write'
import { Store } from '../../apps/miniprogram/src/services/mock/store'
import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'

test('006 旧档保留，重启后回执仍防换参且不存昵称和邀请原文', async () => {
  const { store, a, b, ref } = household(true)
  const x = { familyId: 'A', operationId: 'save', expectedVersion: 0, label: '小姨' }
  await a.bus.call('caregiver.save', x)
  const restored = new Store(JSON.parse(JSON.stringify(store.data)))
  const bus = createSchedule(new Runtime(), [], undefined, undefined, restored)
  await bus.call('caregiver.save', x)
  expect(restored.data.rosters.A.caregivers.filter((c) => c.label === '小姨')).toHaveLength(1)
  await expect(bus.call('caregiver.save', { ...x, label: '大姨' })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
  expect(JSON.stringify(restored.data.receipts)).not.toContain('小姨')
  expect(JSON.stringify(restored.data.receipts)).not.toContain(ref)
  expect(await b.bus.call('invite.inspect', { inviteRef: ref })).toEqual({ state: 'pending', version: 1 })
})
test('006 页面在切家、切账号、换代、退出后拒绝旧操作，确认内容变化换号', async () => {
  const { a } = household()
  const s = a.rt.session(),
    scope = pageScope(s)
  const op = operationFor()
  expect(op('一')).toBe(op('一'))
  expect(op('二')).not.toBe(op('一'))
  expect(scope.current({ ...s, membershipGeneration: 2 })).toBe(false)
  expect(scope.current({ ...s, familyId: 'C' })).toBe(false)
  a.rt.delay = 10
  const delayed = a.bus.call('family.roster', { familyId: 'A' })
  a.rt.actor = 'mock-grandma'
  expect(scope.current(a.rt.session())).toBe(false)
  await expect(delayed).rejects.toThrow('FORBIDDEN')
  scope.close()
  expect(scope.current(s)).toBe(false)
})

test('006 身份新家跳过再补选、旧家庭同名和原分工', async () => {
  const {
    a: { bus },
    store
  } = household()
  const x = { familyId: 'A' },
    w = { ...x, expectedVersion: 1, operationId: 'skip' }
  expect(await bus.call('family.identity', x)).toEqual({ state: 'prompt', membershipVersion: 1 })
  expect(await bus.call('family.skipIdentity', w)).toEqual({ state: 'skipped', membershipVersion: 2 })
  const y = { ...x, expectedVersion: 0, operationId: 'self', label: '  ' }
  await expect(bus.call('caregiver.createSelf', y)).rejects.toThrow('INVALID_INPUT')
  await expect(bus.call('caregiver.createSelf', { ...y, label: '妈妈' })).rejects.toThrow('REVIEW_REQUIRED')
  const before = structuredClone(store.data.tasks)
  await bus.call('caregiver.bindSelf', { ...w, operationId: 'bind', caregiverId: 'mom' })
  expect(await bus.call('family.skipIdentity', w)).toMatchObject({ state: 'bound', caregiverId: 'mom' })
  expect(store.data.tasks).toEqual(before)
  const { a } = household(true)
  expect(await a.bus.call('family.identity', x)).toMatchObject({ state: 'skipped' })
  await a.bus.call('caregiver.bindSelf', { ...w, caregiverId: 'uncle2' })
  expect(await a.bus.call('family.identity', x)).toMatchObject({ caregiverId: 'uncle2' })
})
