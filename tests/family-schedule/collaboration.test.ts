import { expect, test } from 'vitest'
import * as contracts from '../../packages/contracts/src'
import { digest } from '../../cloudfunctions/family/handoff/links'

test('邀请按用途隔离，接受不能指定账号、家庭或照护人编号', () => {
  const inviteRef = 'a'.repeat(48)
  const input = { inviteRef, displayName: '小晴', expectedVersion: 1, operationId: 'accept' }
  const schema = contracts.inviteInputs['invite.accept']
  expect(contracts.safeParse(schema, input).success).toBe(true)
  for (const extra of [
    { code: 'short' },
    { displayName: ' ' },
    { displayName: 'a'.repeat(21) },
    { familyId: 'A' },
    { actorId: 'a' },
    { caregiverId: 'dad' }
  ])
    expect(contracts.safeParse(schema, { ...input, ...extra }).success).toBe(false)
  expect(contracts.inviteDigest(digest, inviteRef)).not.toBe(digest(['help', inviteRef]))
})

test('只从完整合法的本家时刻或无疑点的通知时间生成提醒', () => {
  const fact = { date: '2026-12-30', kind: 'meeting' as const, time: '16:30' }
  const at = contracts.taskInstant
  expect(at({ sourceFacts: fact })).toBe(Date.parse('2026-12-30T08:30:00Z'))
  for (const change of [
    { pending: '核对' },
    { date: '2026-02-29' },
    { time: '24:00' },
    { date: undefined },
    { time: '16:60' }
  ])
    expect(at({ sourceFacts: { ...fact, ...change } })).toBeUndefined()
  expect(
    at({ homeSchedule: { precision: 'period', date: fact.date, period: '下午' }, sourceFacts: fact })
  ).toBeUndefined()
})
test('提醒拒绝代填收件人、非法代次和模板', () => {
  const schema = contracts.reminderInputs['reminder.enable']
  const input = {
    familyId: 'A',
    taskId: 'a',
    expectedVersion: 1,
    operationId: 'enable',
    templateKey: 'once',
    fireAt: 1,
    authorization: 'accepted',
    generation: 0
  }
  expect(contracts.safeParse(schema, input).success).toBe(true)
  for (const patch of [{ actorId: 'u' }, { generation: -1 }, { templateKey: 'fake' }, { fireAt: -1 }])
    expect(contracts.safeParse(schema, { ...input, ...patch }).success).toBe(false)
})

import { household } from './identity-fixtures'
test('006 通用卡严格校验、同名不自动关联、仅本人及管理员看到资料', async () => {
  const { a, b, c } = household()
  const familyId = 'A',
    w = { familyId, operationId: 'general', expectedVersion: 0 }
  const { inviteId, inviteRef } = await a.bus.call('invite.createGeneral', w)
  const q = { inviteRef },
    apply = {
      inviteRef,
      operationId: 'apply',
      expectedVersion: 1,
      requestedLabel: '妈妈',
      displayName: '橘子',
      avatar: 'mom'
    }
  await expect(b.bus.call('invite.inspect', q)).rejects.toThrow('LINK_UNAVAILABLE')
  await expect(
    b.bus.call('invite.accept', { ...q, operationId: 'old', expectedVersion: 1, displayName: '冒充' })
  ).rejects.toThrow('LINK_UNAVAILABLE')
  for (const extra of [{ requestedLabel: ' ' }, { avatar: 'http://photo' }, { familyId }, { actorId: 'a' }])
    await expect(b.bus.call('invite.apply', { ...apply, ...extra } as never)).rejects.toThrow('INVALID_INPUT')
  await b.bus.call('invite.apply', apply)
  await expect(c.bus.call('invite.open', q)).rejects.toThrow('LINK_UNAVAILABLE')
  expect(JSON.stringify(await a.bus.call('invite.manage', { familyId }))).not.toContain('橘子')
  expect((await a.bus.call('invite.manage', { familyId, inviteId })).detail).toMatchObject({
    requestedLabel: '妈妈',
    displayName: '橘子'
  })
  const x = { familyId, inviteId, operationId: 'decide', expectedVersion: 2 }
  await expect(
    a.bus.call('invite.decide', { ...x, decision: { kind: 'create', label: '妈妈' } })
  ).rejects.toThrow('REVIEW_REQUIRED')
  await expect(
    a.bus.call('invite.decide', { ...x, decision: { kind: 'link', caregiverId: 'dad', caregiverVersion: 1 } })
  ).rejects.toThrow('REVIEW_REQUIRED')
  await a.bus.call('invite.decide', {
    ...x,
    decision: { kind: 'link', caregiverId: 'mom', caregiverVersion: 1 }
  })
  expect((await a.bus.call('family.roster', { familyId })).caregivers[1]).toMatchObject({
    memberRef: 'mock-b',
    displayName: '橘子',
    avatar: 'mom'
  })
})
