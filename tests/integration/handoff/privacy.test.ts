import { expect, test } from 'vitest'
import { scene, note, target, op } from './local'
import { helpPath } from '../../../apps/miniprogram/src/pages/help/routes'

test('003-01 未激活、取消与过期草案都不转移责任', async () => {
  const s = scene(),
    t = { ...s.task() }
  const p = await s.prepare()
  expect(p.instruction).toBe(note)
  await expect(s.u.call('help.open', { ref: p.previewRef })).rejects.toThrow('LINK_UNAVAILABLE')
  s.clock('2026-12-30T15:50:00')
  await expect(s.activate(p)).rejects.toThrow()
  expect(s.task()).toEqual(t)
})
test.each(['mom', 'dad', 'gran', 'admin'] as const)('003-02 %s 主动分享与转发只给通用摘要', async (who) => {
  const s = scene()
  const t = s.task()
  t.title = '去秘密学校接大宝，妈妈的手机号'
  const p = await s.prepare(s[who])
  await expect(s.activate(p, s.u)).rejects.toThrow()
  const { ref } = await s.activate(p, s[who])
  expect(helpPath(ref)).toMatch(/^\/pages\/help\/index\?ref=[a-f0-9]{48}$/)
  const card = await s.v.call('help.open', { ref })
  expect(card).toEqual({
    kind: 'pickup',
    taskAt: '2026-12-30T16:30:00+08:00',
    respondUntil: '2026-12-30T16:30:00+08:00',
    accessUntil: '2026-12-31T00:00:00+08:00',
    actions: ['offer', 'decline']
  })
  expect(p.summary).toEqual({ ...card, actions: undefined })
  expect(s.task().responsibleCaregiverId).toBe('D-gran')
  expect(s.reminder()).toBe('scheduled')
  expect(JSON.stringify(s.store.data)).not.toContain(ref)
  await expect(s.u.call('class.open', { classRef: ref })).rejects.toThrow('LINK_UNAVAILABLE')
  for (const wrong of ['class-spring', 'invite', 'bogus'])
    await expect(s.u.call('help.open', { ref: wrong })).rejects.toThrow('LINK_UNAVAILABLE')
})
test('外部、失效关系、伪造身份与跨家访问均被拒绝', async () => {
  const s = scene()
  await expect(s.prepare(s.u)).rejects.toThrow('FORBIDDEN')
  await expect(s.prepare(s.dad, { familyId: 'A' })).rejects.toThrow()
  await expect(s.prepare(s.u, { actorId: 'help-mom' } as never)).rejects.toThrow('INVALID_INPUT')
  const d = await s.prepare(s.dad)
  const m = s.dad.rt.memberships.find((m) => m.actorId === s.dad.rt.actor)!
  m.state = 'removed'
  await expect(s.prepare(s.dad)).rejects.toThrow('FORBIDDEN')
  m.state = 'active'
  m.membershipGeneration++
  await expect(s.activate(d, s.dad)).rejects.toThrow()
  await expect(s.u.call('memory.explain', { familyId: 'D' })).rejects.toThrow()
  await expect(s.u.call('family.roster', { familyId: 'D' })).rejects.toThrow()
  await expect(
    s.u.call('task.setDone', { ...target, operationId: op(), expectedVersion: 0, done: true })
  ).rejects.toThrow()
})
test('并行草案只能激活同内容同一请求，重发不延时，不覆盖发起人', async () => {
  const s = scene()
  const [p, q, r] = await Promise.all([
    s.prepare(),
    s.prepare(s.dad),
    s.prepare(s.gran, { instruction: '修改' })
  ])
  const [{ ref: a }, { ref: b }] = await Promise.all([s.activate(p), s.activate(q, s.dad)])
  expect(a).not.toBe(b)
  const id = s.task().handoffId
  expect(id).toBeTruthy()
  await expect(s.activate(r, s.gran)).rejects.toThrow('REQUEST_CHANGED')
  const c = await s.share()
  expect(s.task().handoffId).toBe(id)
  expect(new Set([a, b, c]).size).toBe(3)
  for (const ref of [a, b, c])
    expect((await s.v.call('help.open', { ref })).accessUntil).toBe(p.summary.accessUntil)
  expect((await s.view()).help?.canRevoke).toBe(true)
})
test('003-11 接送前半小时提示，只有计划人选不能算落实', async () => {
  const s = scene()
  await s.share()
  expect((await s.view()).help?.urgent).toBeFalsy()
  s.clock('2026-12-30T16:00:00')
  expect((await s.view()).help?.urgent).toBe(true)
  const b = scene()
  b.task().responsibleCaregiverId = undefined
  b.task().assignmentState = 'proposed'
  b.clock('2026-12-30T16:22:00')
  await b.share()
  expect((await b.view()).help?.urgent).toBe(true)
})
test('缺日期、接送缺时刻、完成、已过期、说明非文字及非法截止均不发卡', async () => {
  const s = scene()
  for (const accessUntil of [0, Date.parse('2026-12-31T00:01:00+08:00')])
    await expect(s.prepare(s.mom, { accessUntil })).rejects.toThrow()
  await expect(s.prepare(s.mom, { instruction: s.task() as never })).rejects.toThrow('INVALID_INPUT')
  s.task().done = true
  await expect(s.prepare()).rejects.toThrow()
  s.task().done = false
  s.task().homeSchedule = undefined
  await expect(s.prepare()).rejects.toThrow()
  s.task().homeSchedule = { precision: 'day', date: '2026-12-30' }
  await expect(s.prepare()).rejects.toThrow()
  s.task().title = '带好水壶'
  expect((await s.prepare()).summary.respondUntil).toBe('2026-12-31T00:00:00+08:00')
  s.clock('2026-12-31T00:00:00')
  await expect(s.prepare()).rejects.toThrow()
})
test('同一预览重复点激活只写一次，不因切换账号再次激活；取消后不能复用旧草稿', async () => {
  const s = scene(),
    p = await s.prepare()
  const { ref } = await s.activate(p)
  const v = s.store.data.revisions.D
  expect(await s.activate(p)).toEqual({ ref })
  expect(s.store.data.revisions.D).toEqual(v)
  await s.mom.call('help.revoke', {
    familyId: 'D',
    requestId: s.task().handoffId!,
    operationId: op(),
    expectedVersion: 1
  })
  await expect(s.activate(p)).rejects.toThrow()
})
