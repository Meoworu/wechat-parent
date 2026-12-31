import { expect, test } from 'vitest'
import { scene, op, respond, decision, review, take, note, membership, target } from './local'

test('003-03 拒绝、撤回只处理本人，不改变提醒和责任', async () => {
  const s = scene(),
    ref = await s.share()
  expect((await respond(s.u, ref, false)).declined).toBe(true)
  const mine = (await respond(s.u, ref)).mine!
  expect((await respond(s.u, ref)).mine).toEqual(mine)
  expect((await s.view()).help?.state).toBe('waiting')
  expect(await s.v.call('help.open', { ref })).not.toHaveProperty('mine')
  const x = { ref, responseId: mine.responseId, operationId: op(), expectedVersion: mine.version }
  await expect(s.v.call('help.withdraw', x)).rejects.toThrow()
  await s.u.call('help.withdraw', x)
  expect((await review(s)).offers).toEqual([])
  expect(s.task().responsibleCaregiverId).toBe('D-gran')
  expect(s.reminder()).toBe('scheduled')
  await expect(s.admin.call('help.confirm', decision(s, mine))).rejects.toThrow('REQUEST_CHANGED')
})
test.each([1, 2, 3, 4, 5])('003-04 / 003-05 双人响应、同时确认第 %i 轮，重放与转发不能多授权', async (i) => {
  const s = scene(),
    ref = await s.share(),
    people = [s.u, s.v]
  const offers = await Promise.all(people.map((p) => respond(p, ref)))
  const choices = offers.map((c) => decision(s, c.mine!))
  const list = (await review(s)).offers
  expect(list.map((a) => a.displayAlias)).toEqual(['舅舅', '舅舅'])
  expect(new Set(list.map((a) => a.matchCode)).size).toBe(2)
  await expect(review(s, s.u)).rejects.toThrow()
  await expect(review(s, s.dad)).rejects.toThrow()
  await expect(s.v.call('help.confirm', choices[0])).rejects.toThrow()
  await expect(s.u.call('help.detail', { ref })).rejects.toThrow('LINK_UNAVAILABLE')
  const a = i % 2,
    b = 1 - a
  const results = await Promise.allSettled([
    s.mom.call('help.confirm', choices[a]),
    s.gran.call('help.confirm', choices[b])
  ])
  expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
  const version = s.task().version
  await s.mom.call('help.confirm', choices[a])
  expect(s.task().version).toBe(version)
  await expect(
    s.mom.call('help.confirm', { ...choices[b], operationId: choices[a].operationId })
  ).rejects.toThrow('IDEMPOTENCY_CONFLICT')
  expect(await people[a].call('help.detail', { ref })).toMatchObject({ instruction: note, status: 'taken' })
  await expect(people[b].call('help.detail', { ref })).rejects.toThrow('LINK_UNAVAILABLE')
  expect(s.store.data.rosters.D.caregivers).toHaveLength(3)
  expect(s.store.data.tasks).toHaveLength(1)
  expect(s.reminder()).toBe('cancelled')
  expect(s.task().temporary).toBe(true)
})
test('003-06 有权人一旦参与，撤回也不能自我确认或确认别人。未核实、错号均拒绝', async () => {
  const s = scene(),
    ref = await s.share(s.dad)
  const mine = (await respond(s.dad, ref)).mine!
  const x = decision(s, mine)
  await expect(s.dad.call('help.confirm', x)).rejects.toThrow('FORBIDDEN')
  await expect(s.gran.call('help.confirm', { ...x, verified: false })).rejects.toThrow()
  await expect(s.gran.call('help.confirm', { ...x, matchCode: 'wrong' })).rejects.toThrow()
  await s.dad.call('help.withdraw', {
    ref,
    operationId: op(),
    responseId: mine.responseId,
    expectedVersion: mine.version
  })
  const y = decision(s, (await respond(s.v, ref)).mine!)
  await expect(s.dad.call('help.confirm', y)).rejects.toThrow('FORBIDDEN')
  const { verified, matchCode, ...reject } = y
  await s.admin.call('help.reject', reject)
  await expect(s.v.call('help.detail', { ref })).rejects.toThrow()
  expect((await review(s)).offers).toEqual([])
  expect(s.task().responsibleCaregiverId).toBe('D-gran')
})
test('003-07 爸爸回原任务，不能生成外部授权', async () => {
  const s = scene(),
    ref = await take(s, s.dad)
  expect(await s.dad.call('help.detail', { ref })).toEqual({ ...target, status: 'member' })
  expect(s.task()).toMatchObject({
    temporary: true,
    responsibleCaregiverId: 'D-dad',
    assignmentState: 'confirmed'
  })
  expect(s.store.data.help?.grants).toEqual([])
})
test.each([1, 2, 3, 4, 5])('003-09 确认丢回复%d，按原号核对，拒绝切人', async () => {
  const s = scene(),
    ref = await s.share()
  const x = decision(s, (await respond(s.u, ref)).mine!)
  s.admin.rt.nextWrite = 'loseReply'
  await expect(s.admin.call('help.confirm', x)).rejects.toThrow('CHECK_STATUS')
  expect(await s.admin.call('help.status', { ...target, operationId: x.operationId })).toMatchObject({
    state: 'taken',
    recorded: true
  })
  expect(await s.mom.call('help.status', { ...target, operationId: x.operationId })).toMatchObject({
    recorded: false
  })
  expect(s.store.data.help?.grants).toHaveLength(1)
})
test('003-12 截止时拒绝确认', async () => {
  const s = scene(),
    ref = await s.share(),
    x = decision(s, (await respond(s.u, ref)).mine!)
  s.clock('2026-12-30T16:30:00')
  await expect(s.admin.call('help.confirm', x)).rejects.toThrow()
  expect(s.task().responsibleCaregiverId).toBe('D-gran')
})
test.each([false, true])('003-20 / 003-21 成员离开，重新加入=%s，旧核对失效', async (rejoin) => {
  const s = scene(),
    ref = await s.share(),
    x = decision(s, (await respond(s.dad, ref)).mine!)
  membership(s, s.dad, false)
  if (rejoin) membership(s, s.dad, true)
  expect(await review(s)).toMatchObject({ offers: [], changed: true })
  await expect(s.admin.call('help.confirm', x)).rejects.toThrow('REQUEST_CHANGED')
  expect(s.store.data.help?.grants).toHaveLength(0)
  expect(s.task().responsibleCaregiverId).toBe('D-gran')
})
test('003-22 外部变家人，同记录换编号，旧版本和旧编号都不能操作', async () => {
  const s = scene(),
    ref = await s.share(),
    x = decision(s, (await respond(s.u, ref)).mine!)
  membership(s, s.u, true)
  const y = decision(s, (await respond(s.u, ref)).mine!)
  expect(y.responseId).toBe(x.responseId)
  expect(y.matchCode).not.toBe(x.matchCode)
  await expect(s.admin.call('help.confirm', x)).rejects.toThrow('REQUEST_CHANGED')
  await expect(s.admin.call('help.confirm', { ...y, matchCode: x.matchCode })).rejects.toThrow()
  await s.admin.call('help.confirm', y)
  expect(s.task()).toMatchObject({ responsibleCaregiverId: 'new', temporary: true })
  expect(s.store.data.help?.grants).toHaveLength(0)
})
test('离家后可按外部身份重新回应，不能读原家庭也不能继承旧选择', async () => {
  const s = scene(),
    ref = await s.share()
  const old = decision(s, (await respond(s.dad, ref)).mine!)
  membership(s, s.dad, false)
  await expect(s.dad.call('family.roster', { familyId: 'D' })).rejects.toThrow('FORBIDDEN')
  const next = decision(s, (await respond(s.dad, ref)).mine!)
  expect(next.matchCode).not.toBe(old.matchCode)
  await expect(s.admin.call('help.confirm', old)).rejects.toThrow('REQUEST_CHANGED')
  await s.admin.call('help.confirm', next)
  expect((await s.dad.call('help.detail', { ref })).status).toBe('taken')
  expect(s.task().responsibleCaregiverId).toBeUndefined()
  membership(s, s.dad, true)
  await expect(s.dad.call('help.detail', { ref })).rejects.toThrow('LINK_UNAVAILABLE')
})
test('保存本人意愿时身份发生变化，需要重新响应', async () => {
  const s = scene(),
    ref = await s.share()
  s.u.rt.delay = 20
  const delayed = respond(s.u, ref)
  membership(s, s.u, true)
  await expect(delayed).rejects.toThrow('REQUEST_CHANGED')
  expect((await review(s)).offers).toEqual([])
})
