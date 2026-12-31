import { expect, test } from 'vitest'
import { nonBlank, parse, strictObject } from '../../packages/contracts/src'

test('去掉首尾空白，拒绝空值和额外字段', () => {
  const schema = strictObject({ title: nonBlank })
  expect(parse(schema, { title: '  带水壶 ' })).toEqual({ title: '带水壶' })
  expect(() => parse(schema, { title: '  ' })).toThrow()
  expect(() => parse(schema, { title: '水壶', role: 'owner' })).toThrow()
})

import { scheduleTime, failure, accountSchema } from '../../packages/contracts/src'
test('时间精度、可信映射与错误脱敏', () => {
  const input = { date: '2026-12-29', precision: 'period', period: '晚上' }
  expect(parse(scheduleTime, input)).toEqual(input)
  expect(() => parse(scheduleTime, { ...input, date: '2026-02-30' })).toThrow()
  expect(() => parse(accountSchema, { actorId: 'a', role: 'owner' })).toThrow()
  expect(failure(new Error('隐私'))).toEqual({ ok: false, code: 'UNAVAILABLE' })
})

import { selectFamily, childSchema } from '../../packages/contracts/src'
test('家庭切换只接受本人有效关系，孩子不能附带账号', () => {
  const member = { actorId: 'me', familyId: 'A', state: 'active', role: 'member',
    membershipGeneration: 1, updatedAt: '2026-12-29T02:00:00Z', version: 1 } as const
  expect(selectFamily('me', 'A', [member])).toBe(member)
  expect(() => selectFamily('me', 'B', [member])).toThrow('FORBIDDEN')
  expect(() => selectFamily('me', 'A', [{ ...member, state: 'removed' }])).toThrow()
  expect(() => parse(childSchema, { ...member, childId: 'child', nickname: '大宝' })).toThrow()
})

import { commandBus, requireVersion, manual } from '../../packages/contracts/src'
test('命令须显式注册，默认不指定负责人', async () => {
  await expect(commandBus({}).call('session.open', {})).rejects.toThrow('UNAVAILABLE')
  expect(() => requireVersion(3, 2)).toThrow('STALE_VERSION')
  expect(manual.firstAssignment({ familyId: 'A', taskId: 'a' })).toEqual({})
})
