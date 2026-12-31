import { test, expect } from 'vitest'
import { invitePath, inviteReference } from '../../apps/miniprogram/src/pages/invite/route'
test('家庭邀请路径只有随机引用，拒绝夹带身份、核对码和跨用途引用', () => {
  const ref = 'a'.repeat(48)
  expect(invitePath(ref)).toBe('/pages/invite/index?ref=' + ref)
  expect(inviteReference({ ref })).toBe(ref)
  for (const x of [
    { ref, code: 'unsafe' },
    { ref, familyId: 'A' },
    { ref: 'class-spring' },
    { ref: ref + '&extra' }
  ])
    expect(inviteReference(x)).toBeUndefined()
})

import { household } from './identity-fixtures'
import { invitationTitle, privateHint, shareEntry } from '../../apps/miniprogram/src/pages/invite/route'
test('006 仅当前页面的主动分享使用通用外层卡，取消可复用，旧指定卡可不填昵称', async () => {
  const { ref, b, store } = household(true)
  const session = b.rt.session()
  const share = shareEntry(session)
  share.ready(ref)
  expect(invitationTitle).toBe('邀请你一起照顾孩子')
  expect(privateHint).toContain('单独发给本人')
  expect(share.path(session, 'button')).toBe(invitePath(ref))
  expect(share.path(session, 'menu')).toBeUndefined()
  expect(share.path(session, 'button')).toBe(invitePath(ref))
  expect(share.path({ ...session, membershipGeneration: 3 }, 'button')).toBeUndefined()
  share.clear()
  expect(share.path(session, 'button')).toBeUndefined()
  const x = { inviteRef: ref }
  const tasks = structuredClone(store.data.tasks)
  expect(await b.bus.call('invite.open', x)).toMatchObject({ mode: 'targeted', targetLabel: '妈妈' })
  expect(await b.bus.call('invite.join', { ...x, operationId: 'join', expectedVersion: 1 })).toEqual({
    state: 'accepted',
    familyId: 'A'
  })
  expect(store.data.tasks).toEqual(tasks)
  expect(b.rt.session().familyId).toBe('B')
})
test('模拟指定邀请过期后，即使重开工具回到固定场景时间也不恢复', async () => {
  const { advance, b, ref } = household(true)
  advance(86400000)
  await expect(b.bus.call('invite.open', { inviteRef: ref })).rejects.toThrow()
  advance(-86400000)
  await expect(b.bus.call('invite.open', { inviteRef: ref })).rejects.toThrow()
})
test('旧家庭服务缺少邀请管理时只允许按指定称呼核对同一张待接受邀请', async () => {
  const { pendingInvite, previewInvitation } = await import('../../apps/miniprogram/src/pages/invite/compat')
  const { a } = household(true)
  const fallback = {
    call: async (action: string, input: any) => {
      if (action === 'invite.manage' || action === 'invite.previewIntro') throw { code: 'UNAVAILABLE' }
      return a.bus.call(action as 'family.roster', input)
    }
  } as typeof a.bus
  expect(await previewInvitation(fallback, 'A', 'mom')).toEqual({
    defaultHeadline: '一起照顾孩子',
    defaultNote: '小橘子家庭日程'
  })
  await expect(previewInvitation(fallback, 'A')).rejects.toMatchObject({ code: 'UNAVAILABLE' })
  expect(await pendingInvite(fallback, 'A', 'old', 'mom')).toEqual({ inviteId: 'old', version: 1 })
  expect(await pendingInvite(fallback, 'A', 'other', 'mom')).toBeUndefined()
  expect(await pendingInvite(fallback, 'A', 'old', 'dad')).toBeUndefined()
  await expect(pendingInvite(fallback, 'A', 'old')).rejects.toMatchObject({ code: 'UNAVAILABLE' })
  await expect(
    pendingInvite(
      {
        call: async () => {
          throw { code: 'FORBIDDEN' }
        }
      },
      'A',
      'old',
      'mom'
    )
  ).rejects.toMatchObject({ code: 'FORBIDDEN' })
})
