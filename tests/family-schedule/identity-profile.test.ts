import { test, expect } from 'vitest'
import { household } from './identity-fixtures'
import { displayTitle } from '../../apps/miniprogram/src/components/time'
import { publicDraft, candidates } from '../../apps/miniprogram/src/services/chat/merge'
import type { ChatCard } from '../../apps/miniprogram/src/services/chat/card'

test('006 旧家庭资料默认、取消、冲突、头像与恢复默认', async () => {
  const { a, b, ref } = household(true)
  const familyId = 'A',
    q = { familyId }
  expect(await a.bus.call('family.profile', q)).toEqual({ version: 0 })
  const x = { familyId, operationId: 'name', expectedVersion: 0, name: ' 幸福之家 ', avatar: 'kid' }
  for (const extra of [{ name: ' ' }, { avatar: 'wxfile://fake' }, { avatar: 'x'.repeat(16385) }])
    await expect(a.bus.call('family.saveProfile', { ...x, ...extra })).rejects.toThrow('INVALID_INPUT')
  expect(await a.bus.call('family.saveProfile', x)).toEqual({ name: '幸福之家', avatar: 'kid', version: 1 })
  await expect(a.bus.call('family.saveProfile', { ...x, operationId: 'conflict' })).rejects.toThrow(
    'STALE_VERSION'
  )
  await b.bus.call('invite.join', { inviteRef: ref, operationId: 'join', expectedVersion: 1 })
  await b.bus.call('family.saveProfile', { ...x, familyId: 'B' })
  const dir = await b.bus.call('family.directory', { familyId: 'B' })
  expect(dir.map((d) => d.name)).toEqual(['幸福之家', '幸福之家'])
  expect(new Set(dir.map((d) => d.marker)).size).toBe(2)
  await b.bus.call('family.select', { familyId, operationId: 'switch' })
  await expect(b.bus.call('family.saveProfile', x)).rejects.toThrow('FORBIDDEN')
  expect(
    await a.bus.call('family.saveProfile', {
      ...x,
      expectedVersion: 1,
      name: null,
      avatar: null,
      operationId: 'reset'
    })
  ).toEqual({ version: 2 })
})
test('006 本人资料部分清空与他人保护、删除再加入旧授权不恢复', async () => {
  const { a, b, ref } = household(true)
  const familyId = 'A',
    x = { familyId, caregiverId: 'mom', operationId: 'edit', expectedVersion: 2 }
  await b.bus.call('invite.join', {
    inviteRef: ref,
    operationId: 'join',
    expectedVersion: 1,
    displayName: '小橘',
    avatar: 'mom'
  })
  await b.bus.call('family.select', { familyId, operationId: 'select' })
  await expect(a.bus.call('caregiver.save', { ...x, label: '母亲', avatar: 'dad' })).rejects.toThrow(
    'FORBIDDEN'
  )
  await expect(a.bus.call('caregiver.profile', { ...x, displayName: '新名' })).rejects.toThrow('FORBIDDEN')
  for (const extra of [{}, { displayName: '长'.repeat(21) }, { avatar: 'path' }, { label: '妈妈' }])
    await expect(b.bus.call('caregiver.profile', { ...x, ...extra })).rejects.toThrow('INVALID_INPUT')
  const r = await b.bus.call('caregiver.profile', { ...x, displayName: null })
  expect(r.caregivers[1].displayName).toBeUndefined()
  expect(r.caregivers[1].avatar).toBe('mom')
  await a.bus.call('member.remove', { ...x, expectedVersion: 3 })
  await expect(b.bus.call('family.roster', { familyId })).rejects.toThrow('FORBIDDEN')
  await expect(b.bus.call('invite.open', { inviteRef: ref })).rejects.toThrow('LINK_UNAVAILABLE')
})
test('006 关联事项保留孩子昵称，手写昵称不重复，无归属不补名', () => {
  for (const [title, expected] of [
    ['带水壶', '小米 · 带水壶'],
    ['小米 · 带水壶', '小米 · 带水壶'],
    ['确认小米穿好校服', '确认小米穿好校服']
  ]) {
    expect(displayTitle({ title, childName: '小米', childId: 'a', singleChild: true } as never)).toBe(
      expected
    )
  }
  expect(displayTitle({ title: '买牛奶', childName: '小米' } as never)).toBe('买牛奶')
})
test('006 聊天旧昵称不能替代当前名单或流出跨家草稿', () => {
  const c = {
    title: '春游',
    rows: [{ scope: 'public', title: '小米带水', date: '2026-12-30', kind: 'item' }],
    plans: { x: { childId: 'id' } },
    childNames: { id: '小米' }
  } as unknown as ChatCard
  expect(publicDraft(c, [])).toBeUndefined()
  c.rows[0].title = '出发'
  const p = { selector: '小满', changes: [] } as never
  expect(candidates([c], p, '2026-12-29', { id: '小满' })).toHaveLength(1)
  expect(candidates([c], { selector: '小米', changes: [] } as never, '2026-12-29', {})).toHaveLength(0)
})

import { childHeadline } from '../../cloudfunctions/family/roster/profile'
test.each([
  [[], '孩子'],
  [['小米', '小满'], '小米和小满'],
  [['小满', '小满'], '孩子们'],
  [['小小小小米', '小小小小满'], '孩子们'],
  [['甲', '乙', '丙'], '孩子们']
] as const)('006 组合昵称 %j', (names, expected) => {
  expect(childHeadline({ children: names.map((nickname) => ({ nickname, state: 'active' })) } as never)).toBe(
    '一起照顾' + expected
  )
})
test('006 重名家庭与孩子的显示只按当前目录和稳定 ID，不按旧称呼识别', async () => {
  const { familyName, personLabel, planNames } = await import('../../apps/miniprogram/src/services/roster')
  const s = { familyId: 'A', familyIds: ['A', 'B'] } as never
  const directory = [
    { familyId: 'A', name: '小家', marker: '家庭 1' },
    { familyId: 'B', name: '小家', marker: '家庭 2' }
  ] as never
  expect(familyName(s, 'B', directory)).toBe('小家 · 家庭 2')
  expect(familyName(s, 'C', [{ familyId: 'C', name: '已失权' }] as never)).not.toContain('已失权')
  const kids = [
    { childId: 'k', nickname: '小米' },
    { childId: 's', nickname: '小米' },
    { childId: 'm', nickname: '小满' }
  ]
  expect(personLabel(kids, 1)).toBe('小米 · 2')
  expect(personLabel(kids, 2)).toBe('小满')
  expect(planNames(kids, [{ childId: 's' }, { childId: 'deleted' }, { childId: 's' }, {}])).toBe('小米 · 2')
  expect(planNames(kids, [])).toBe('')
})
test('编辑时身份失效应关闭旧资料，断网保留输入，迟到的旧页面不能清空新会话', async () => {
  const { checkMembership } = await import('../../apps/miniprogram/src/services/session')
  const { a, b, ref } = household(true)
  await b.bus.call('invite.join', { inviteRef: ref, operationId: 'join', expectedVersion: 1 })
  await b.bus.call('family.select', { familyId: 'A', operationId: 'select' })
  let revoked = 0,
    visible = true
  const check = () =>
    checkMembership(
      b.bus,
      'A',
      () => visible,
      () => revoked++
    )
  await check()
  b.rt.online = false
  await check()
  expect(revoked).toBe(0)
  b.rt.online = true
  const mom = (await a.bus.call('family.roster', { familyId: 'A' })).caregivers.find(
    (c) => c.caregiverId === 'mom'
  )!
  await a.bus.call('member.remove', {
    familyId: 'A',
    caregiverId: 'mom',
    operationId: 'remove',
    expectedVersion: mom.version
  })
  await check()
  expect(revoked).toBe(1)
  const old = check()
  visible = false
  await old
  expect(revoked).toBe(1)
})
test('旧服务无身份编辑接口时只更新本人的头像，保留旧昵称', async () => {
  const { saveOwnProfile } = await import('../../apps/miniprogram/src/services/roster')
  const { b, ref } = household(true)
  await b.bus.call('invite.join', {
    inviteRef: ref,
    operationId: 'join',
    expectedVersion: 1,
    displayName: '小橘'
  })
  await b.bus.call('family.select', { familyId: 'A', operationId: 'select' })
  const mom = (await b.bus.call('family.roster', { familyId: 'A' })).caregivers.find(
    (c) => c.caregiverId === 'mom'
  )!
  const input = {
    familyId: 'A',
    caregiverId: 'mom',
    operationId: 'edit',
    expectedVersion: mom.version,
    displayName: null,
    avatar: 'kid'
  }
  const roster = await saveOwnProfile(b.bus, input, false)
  expect(roster.caregivers.find((c) => c.caregiverId === 'mom')).toMatchObject({
    displayName: '小橘',
    avatar: 'kid'
  })
})
