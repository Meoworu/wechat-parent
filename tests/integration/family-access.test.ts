import { expect, test } from 'vitest'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule, spring } from '../../apps/miniprogram/src/services/mock/schedule'
import { scenes } from '../../apps/miniprogram/src/services/mock/scenes'
import { Store } from '../../apps/miniprogram/src/services/mock/store'
import type { Bus, Input } from '../../packages/contracts/src'

const familyId = 'A'
const base = { familyId, operationId: 'invite', expectedVersion: 1, caregiverId: 'mom' }
const item = { familyId, localItemId: 'a22', title: '带水壶', operationId: 'create' }
function setup() {
  const store = new Store(scenes(spring()))
  function client(actor: Runtime['actor']) {
    const rt = new Runtime()
    rt.actor = actor
    rt.now = () => new Date('2026-12-29T01:00:00Z')
    return { rt, bus: createSchedule(rt, [], undefined, undefined, store) }
  }
  const a = client('mock-owner'),
    b = client('mock-b'),
    c = client('mock-b-member')
  return { store, owner: a.bus, rt: a.rt, b: b.bus, guest: b.rt, c: c.bus, client }
}
async function rows(bus: Bus) {
  const page = await bus.call('schedule.list', { familyId })
  if (!('groups' in page)) throw Error()
  return page.groups.flatMap((g) => g.tasks)
}
const denied = (p: Promise<unknown>) => expect(p).rejects.toThrow('FORBIDDEN')
const expired = (p: Promise<unknown>) => expect(p).rejects.toThrow('LINK_UNAVAILABLE')
function accept({ inviteRef }: { inviteRef: string }, operationId = 'accept') {
  return { inviteRef, displayName: '小晴', operationId, expectedVersion: 1 }
}
test('001-22 独立新增只写一次，跨家读取、伪造副本、来源或账号均被拒', async () => {
  const { owner, b, store } = setup()
  const { task } = await owner.call('task.create', item)
  expect((await owner.call('task.create', item)).task.taskId).toBe(task.taskId)
  expect(store.data.tasks.filter((t) => !t.copyId && t.familyId === familyId)).toHaveLength(1)
  expect(task.copyId).toBeUndefined()
  await denied(rows(b))
  await denied(b.call('family.select', { familyId, operationId: 'fake' }))
  await denied(b.call('task.create', { ...item, familyId: 'B', copyId: 'spring' }))
  await denied(
    b.call('task.edit', {
      familyId: 'B',
      taskId: task.taskId,
      title: 'x',
      operationId: 'edit',
      expectedVersion: 1
    })
  )
  for (const forgery of [
    { actorId: 'mock-owner' },
    { sourceItemId: 'a' },
    { role: 'owner' },
    { responsibleCaregiverId: 'dad' }
  ])
    await expect(b.call('task.create', { ...item, familyId: 'B', ...forgery })).rejects.toThrow(
      'INVALID_INPUT'
    )
})
test('001-11 开卡仅说明范围，空昵称、伪造归属、跨用途和成员管理越权', async () => {
  const { owner, b, c, store } = setup()
  const card = await owner.call('invite.create', base)
  const { inviteRef } = card
  expect(await b.call('invite.inspect', { inviteRef })).toEqual({ state: 'pending', version: 1 })
  expect(JSON.stringify(store.data).includes(inviteRef)).toBe(false)
  expect(Object.keys(card).sort()).toEqual(['inviteId', 'inviteRef', 'version'])
  await denied(b.call('family.roster', { familyId }))
  await denied(rows(b))
  await expired(b.call('class.open', { classRef: inviteRef }))
  await expired(c.call('invite.inspect', { inviteRef: 'class-spring' }))
  await expect(
    b.call('invite.accept', { ...accept(card), familyId } as Input<'invite.accept'>)
  ).rejects.toThrow('INVALID_INPUT')
  await expect(b.call('invite.accept', { ...accept(card), displayName: '  ' })).rejects.toThrow(
    'INVALID_INPUT'
  )
  await denied(rows(b))
  await denied(owner.call('caregiver.bindSelf', { ...base, operationId: 'bind' }))
  await denied(c.call('invite.create', { ...base, familyId: 'B', caregiverId: 'B-mom' }))
})
test.each([1, 2, 3, 4, 5])('001-11 并发接受只绑定一次，移除保留进度，旧入口失权 %i', async () => {
  const { owner, b, c, store } = setup()
  const card = await owner.call('invite.create', base)
  const results = await Promise.allSettled([b, c].map((bus) => bus.call('invite.accept', accept(card))))
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  const [winner, other] = results[0].status === 'fulfilled' ? [b, c] : [c, b]
  await expired(other.call('invite.accept', accept(card, 'again')))
  await winner.call('invite.accept', accept(card, 'reopen'))
  await winner.call('family.select', { familyId, operationId: 'select' })
  expect(
    store.data.memberships!.filter((m) => m.familyId === familyId && m.caregiverId === 'mom')
  ).toHaveLength(1)
  const remove = { ...base, operationId: 'remove', expectedVersion: 2 }
  await denied(winner.call('member.remove', remove))
  await denied(winner.call('invite.create', { ...base, caregiverId: 'dad' }))
  const done = { familyId, taskId: 'a', done: true, expectedVersion: 0, operationId: 'done' }
  await winner.call('task.setDone', done)
  await owner.call('member.remove', remove)
  expect((await rows(owner)).find((t) => t.taskId === 'a')?.done).toBe(true)
  await denied(rows(winner))
  await denied(winner.call('task.setDone', done))
  await expired(winner.call('invite.accept', accept(card)))
})
test('001-12 同名称呼按 ID 邀请，绑定保留任务、本人原家庭和分工，双向十次同步', async () => {
  const { owner, b } = setup()
  const label = { familyId, label: '奶奶', expectedVersion: 0 }
  await owner.call('caregiver.save', { ...label, operationId: 'first' })
  const roster = await owner.call('caregiver.save', { ...label, operationId: 'second' })
  const caregiverId = roster.caregivers.at(-1)!.caregiverId
  const { task } = await owner.call('task.create', { ...item, caregiverId })
  const card = await owner.call('invite.create', { ...base, caregiverId })
  await b.call('task.create', { ...item, familyId: 'B' })
  await b.call('invite.accept', accept(card))
  const session = await b.call('family.select', { familyId, operationId: 'select' })
  expect(session.familyIds).toContain('B')
  expect((await owner.call('family.roster', { familyId })).caregivers.at(-1)).toMatchObject({
    label: '奶奶',
    displayName: '小晴'
  })
  await expect(b.call('invite.accept', { ...accept(card), displayName: '另一人' })).rejects.toThrow(
    'IDEMPOTENCY_CONFLICT'
  )
  expect((await rows(b)).filter((t) => t.responsibleCaregiverId === caregiverId)).toHaveLength(1)
  expect(
    (await b.call('family.roster', { familyId })).caregivers
      .filter((c) => c.memberRef === session.actorId)
      .map((c) => c.caregiverId)
  ).toEqual([caregiverId])
  for (let i = 0; i < 10; i++) {
    const [writer, reader] = i % 2 ? [owner, b] : [b, owner]
    const start = Date.now()
    await writer.call('task.setDone', {
      familyId,
      taskId: task.taskId,
      operationId: 'done' + i,
      done: i % 2 === 0,
      expectedVersion: i
    })
    expect((await rows(reader)).find((t) => t.taskId === task.taskId)?.done).toBe(i % 2 === 0)
    expect(Date.now() - start).toBeLessThan(5000)
  }
  await b.call('family.select', { familyId: 'B', operationId: 'back' })
  await denied(rows(b))
})

test('撤销、过期均不可重开，待接受不能重复邀请', async () => {
  const { owner, rt, b, guest } = setup()
  const card = await owner.call('invite.create', base)
  await expect(owner.call('invite.create', { ...base, operationId: 'again' })).rejects.toThrow()
  await owner.call('invite.cancel', {
    familyId,
    inviteId: card.inviteId,
    expectedVersion: 1,
    operationId: 'cancel'
  })
  await expired(b.call('invite.accept', accept(card)))
  const last = await owner.call('invite.create', { ...base, operationId: 'last' })
  rt.now = guest.now = () => new Date('2026-12-30T01:00:00Z')
  await expired(b.call('invite.inspect', { inviteRef: last.inviteRef }))
  await expired(b.call('invite.accept', accept(last)))
})
test('邀请丢回复、断网重试、移除再加入只用新代次，旧客户端不能复活', async () => {
  const { owner, rt, b, guest, client } = setup()
  rt.nextWrite = 'loseReply'
  await expect(owner.call('invite.create', base)).rejects.toThrow('CHECK_STATUS')
  const card = await owner.call('invite.create', base)
  guest.online = false
  await expect(b.call('invite.accept', accept(card))).rejects.toThrow('OFFLINE')
  guest.online = true
  guest.nextWrite = 'loseReply'
  await expect(b.call('invite.accept', accept(card))).rejects.toThrow('CHECK_STATUS')
  expect(await b.call('invite.inspect', { inviteRef: card.inviteRef })).toEqual({
    state: 'accepted',
    familyId
  })
  await b.call('family.select', { familyId, operationId: 'select' })
  await owner.call('member.remove', { ...base, expectedVersion: 2, operationId: 'remove' })
  const second = client('mock-b').bus
  const next = await owner.call('invite.create', { ...base, caregiverId: 'dad', operationId: 'again' })
  await second.call('invite.accept', accept(next, 'rejoin'))
  expect((await second.call('family.select', { familyId, operationId: 'join' })).membershipGeneration).toBe(2)
  await expired(second.call('invite.accept', accept(card)))
  await denied(rows(b))
  expect((await rows(second)).find((t) => t.taskId === 'a')?.responsibleCaregiverId).toBeUndefined()
})

test('移除清理本人习惯、不可用时段，保留其他成员记录和管理员身份', async () => {
  const { owner, b, store } = setup()
  const card = await owner.call('invite.create', base)
  await b.call('invite.accept', accept(card))
  await b.call('family.select', { familyId, operationId: 'select' })
  const title = '穿运动校服',
    homeSchedule = { date: '2026-12-30', precision: 'minute' as const, time: '07:00' }
  for (const caregiverId of ['mom', 'dad'])
    await owner.call('task.create', {
      familyId,
      localItemId: caregiverId,
      operationId: caregiverId,
      title,
      homeSchedule,
      childId: 'child-1',
      caregiverId
    })
  const scope = { childId: 'child-1', taskKind: 'clothing', dayKind: 'weekday', timeBand: 'morning' } as const
  await owner.call('policy.set', {
    familyId,
    operationId: 'policy',
    expectedVersion: store.data.revisions.A,
    scope,
    mode: 'fixed',
    caregiverId: 'mom'
  })
  const startAt = Date.parse('2026-12-30T06:00:00Z')
  await b.call('availability.set', {
    familyId,
    operationId: 'busy',
    expectedVersion: store.data.revisions.A,
    startAt,
    endAt: startAt + 60000
  })
  expect(store.data.agents!.A.records).toHaveLength(2)
  await owner.call('member.remove', { ...base, expectedVersion: 2, operationId: 'remove' })
  expect(store.data.agents!.A).toMatchObject({
    policies: [],
    unavailable: [],
    records: [{ caregiverId: 'dad' }]
  })
  await owner.call('caregiver.bindSelf', { ...base, caregiverId: 'dad', operationId: 'self' })
  await denied(
    owner.call('member.remove', { ...base, caregiverId: 'dad', expectedVersion: 2, operationId: 'bad' })
  )
})
test('轮询失权立即清空旧家庭页面与孩子筛选', async () => {
  const { HomeState } = await import('../../apps/miniprogram/src/pages/home/state')
  const { owner, b } = setup()
  const card = await owner.call('invite.create', base)
  await b.call('invite.accept', accept(card))
  const session = await b.call('family.select', { familyId, operationId: 'select' })
  const home = new HomeState(b, session, () => {})
  await home.refresh()
  expect(home.view).toBeDefined()
  await owner.call('member.remove', { ...base, expectedVersion: 2, operationId: 'remove' })
  await home.refresh()
  expect(home.view).toBeUndefined()
  expect(home.children).toHaveLength(0)
})
test('成员写入失败无半份授权，昵称不进入班级预览，接受和取消互斥', async () => {
  const { owner, b, store } = setup()
  const card = await owner.call('invite.create', base)
  const { inviteRef } = card
  const rollback = new Store(structuredClone(store.data), () => {
    throw Error('storage')
  })
  const client = new Runtime()
  client.actor = 'mock-b'
  client.now = () => new Date('2026-12-29T01:00:00Z')
  const fail = createSchedule(client, [], undefined, undefined, rollback)
  await expect(fail.call('invite.accept', accept(card))).rejects.toThrow('storage')
  expect((await fail.call('invite.inspect', { inviteRef })).state).toBe('pending')
  await denied(fail.call('family.select', { familyId, operationId: 'bad' }))
  const results = await Promise.allSettled([
    b.call('invite.accept', accept(card)),
    owner.call('invite.cancel', {
      inviteId: card.inviteId,
      familyId,
      operationId: 'cancel',
      expectedVersion: 1
    })
  ])
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
  expect(JSON.stringify(await owner.call('class.open', { classRef: 'class-spring' }))).not.toContain('小晴')
})

test('切换家庭丢回复先查当前会话，旧家的迟到请求不能写入', async () => {
  const { selectHome } = await import('../../apps/miniprogram/src/services/write')
  const { owner, b, guest } = setup()
  await b.call('invite.accept', accept(await owner.call('invite.create', base)))
  guest.nextWrite = 'loseReply'
  expect((await selectHome(b, 'A')).familyId).toBe('A')
  guest.delay = 30
  const late = b.call('task.setDone', {
    familyId: 'A',
    taskId: 'a',
    expectedVersion: 0,
    operationId: 'late',
    done: true
  })
  guest.delay = 0
  await selectHome(b, 'B')
  await denied(late)
  expect((await rows(owner))[0].done).toBe(false)
})

test('打开的待办详情需复核当前家庭、账号和成员代次，断网可以重试', async () => {
  const { Draft } = await import('../../apps/miniprogram/src/pages/task/draft')
  const { owner, b, guest } = setup()
  const card = await owner.call('invite.create', base)
  await b.call('invite.accept', accept(card))
  const session = await b.call('family.select', { familyId, operationId: 'select' })
  const draft = new Draft(b, familyId, '2026-12-29', (await rows(b))[0])
  await draft.checkAccess(session)
  await denied(draft.checkAccess({ ...session, membershipGeneration: 2 }))
  await denied(draft.checkAccess({ ...session, actorId: 'mock-owner' }))
  guest.online = false
  await expect(draft.checkAccess(session)).rejects.toThrow('OFFLINE')
  guest.online = true
  await b.call('family.select', { familyId: 'B', operationId: 'other' })
  await denied(draft.checkAccess(session))
  await b.call('family.select', { familyId, operationId: 'back' })
  await owner.call('member.remove', { ...base, expectedVersion: 2, operationId: 'remove' })
  await denied(draft.checkAccess(session))
})

test('006 申请竞争、占用、跨家、丢响应、撤回与重复批准', async () => {
  const { owner, b, c, guest, store } = setup()
  const make = (operationId: string) =>
    owner.call('invite.createGeneral', { familyId, expectedVersion: 0, operationId })
  const { inviteId, inviteRef } = await make('gen')
  const second = await make('gen2')
  const x = { inviteRef, operationId: 'apply', requestedLabel: '爷爷', expectedVersion: 1 }
  guest.nextWrite = 'loseReply'
  await expect(b.call('invite.apply', x)).rejects.toThrow('CHECK_STATUS')
  expect((await b.call('invite.open', { inviteRef })).state).toBe('reviewing')
  await denied(rows(b))
  await expired(c.call('invite.apply', x))
  await expired(b.call('invite.apply', { ...x, operationId: 'next', inviteRef: second.inviteRef }))
  const target = await owner.call('invite.create', base)
  await expired(b.call('invite.accept', accept(target)))
  const w = {
    inviteId,
    familyId,
    operationId: 'allow',
    expectedVersion: 2,
    decision: { kind: 'create' as const, label: '爷爷' }
  }
  await denied(b.call('invite.decide', { ...w, familyId: 'B' }))
  const out = await Promise.allSettled([
    owner.call('invite.decide', w),
    b.call('invite.withdraw', { inviteRef, operationId: 'stop', expectedVersion: 2 })
  ])
  expect(out.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect((await owner.call('invite.decide', w)).state).toBe('accepted')
  expect(store.data.rosters.A.caregivers.filter((c) => c.label === '爷爷')).toHaveLength(1)
  expect(guest.session().familyId).toBe('B')
  await expired(c.call('invite.open', { inviteRef }))
})

test.each(['reject', 'withdraw', 'cancel', 'expiry'] as const)(
  '006 通用申请 %s 清空资料、失权，另一张卡可用',
  async (kind) => {
    const { owner, b, c, guest, rt, store } = setup()
    const make = (operationId: string) =>
      owner.call('invite.createGeneral', { familyId, operationId, expectedVersion: 0 })
    const card = await make('gen'),
      q = { inviteRef: card.inviteRef }
    const x = {
      ...q,
      operationId: 'do',
      requestedLabel: '姑姑',
      displayName: '仅本次可见',
      expectedVersion: 1
    }
    const second = await make('second')
    const outcome = await Promise.allSettled([
      b.call('invite.apply', x),
      b.call('invite.apply', { ...x, inviteRef: second.inviteRef, operationId: 'other' })
    ])
    expect(outcome.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
    const w = { inviteId: card.inviteId, familyId, expectedVersion: 2, operationId: 'stop' }
    if (kind === 'reject') await owner.call('invite.decide', { ...w, decision: { kind: 'reject' } })
    if (kind === 'withdraw')
      await b.call('invite.withdraw', { ...q, operationId: 'stop', expectedVersion: 2 })
    if (kind === 'cancel') await owner.call('invite.cancel', w)
    if (kind === 'expiry') {
      const end = () => new Date(card.expiresAt)
      guest.now = end
      rt.now = end
    }
    expect(await b.call('invite.open', q)).toEqual({ state: 'ended' })
    await expired(c.call('invite.open', q))
    expect(JSON.stringify(store.data)).not.toContain('仅本次可见')
    expect(guest.session().familyIds).not.toContain(familyId)
    if (kind !== 'expiry')
      expect(
        (await b.call('invite.apply', { ...x, inviteRef: second.inviteRef, operationId: 'other' })).state
      ).toBe('reviewing')
  }
)
test('006 删除后原页不能操作，显式重新开会话回本人家庭', async () => {
  const { owner, b } = setup()
  const card = await owner.call('invite.create', base)
  await b.call('invite.join', { inviteRef: card.inviteRef, operationId: 'join', expectedVersion: 1 })
  await b.call('family.select', { familyId, operationId: 'access' })
  await owner.call('member.remove', { ...base, expectedVersion: 2, operationId: 'del' })
  await denied(rows(b))
  expect((await b.call('session.open', {})).familyId).toBe('B')
})
