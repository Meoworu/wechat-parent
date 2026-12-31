import { CalendarWriter } from '../../apps/miniprogram/src/services/calendar'
import { expect, test, vi } from 'vitest'
import { CommandError, type Bus, type Schedule } from '../../packages/contracts/src'
import { appId, identity, service } from '../../cloudfunctions/family/core/cloudbase'
import { AiReviewSession } from '../../apps/miniprogram/src/services/ai-review'
import { setup } from './schedule-fixture'

const callFunction = vi.hoisted(() => vi.fn())
const phone = vi.hoisted(() => ({
  canIUse: () => true,
  addPhoneCalendar: vi.fn(),
  addPhoneRepeatCalendar: vi.fn(),
  requestSubscribeMessage: vi.fn()
}))
vi.mock('@tarojs/taro', () => ({
  default: {
    ...phone,
    getAccountInfoSync: () => ({ miniProgram: { appId } }),
    cloud: { init() {}, callFunction }
  }
}))

const card = {
  schemaVersion: 1,
  draftRef: 'spring_card',
  createdAt: '2026-12-29T00:59:00Z',
  notice: {
    title: '春游',
    items: [
      { kind: 'meeting', title: '集合', date: '2026-12-30', time: '07:50', place: '学校东门' },
      { kind: 'deadline', title: '签回执', date: '2026-12-29', time: '21:00' },
      ...['穿运动校服', '带水壶', '带遮阳帽'].map((title) => ({ kind: 'item', title, date: '2026-12-30' }))
    ]
  }
}
async function fixture() {
  const ctx = setup()
  const session = await ctx.a.call('session.open', {})
  const { familyId, membershipGeneration } = session
  const key = { familyId, membershipGeneration, draftRef: card.draftRef }
  const page = (bus = ctx.a, current = () => true) =>
    new AiReviewSession(bus, session, card, current, ctx.now)
  const { title, reviewedItems } = page().review
  const save = { ...key, title, reviewedItems, operationId: 'save', revision: 0 }
  const tasks = async (bus = ctx.a, home = familyId) =>
    ((await bus.call('schedule.list', { familyId: home })) as Schedule).groups.flatMap((g) => g.tasks)
  return { ...ctx, session, key, page, save, tasks, familyId }
}

test('T074 云适配器传递会话代次，打开只读，拒绝伪造和换参，原号恢复', async () => {
  const { a, key, save, docs, session } = await fixture()
  const { bus, openSession } = await import('../../apps/miniprogram/src/services/cloud')
  callFunction.mockImplementation(async ({ name, data }) => {
    expect(name).toBe('orangeFamily')
    if (data.action !== 'session.open')
      expect(data.scope).toEqual({
        actorId: session.actorId,
        familyId: key.familyId,
        membershipGeneration: 1
      })
    return { result: { ok: true, data: await a.call(data.action, data.input) } }
  })
  await openSession()
  const before = docs()
  expect(await bus.call('source.resolveDraft', key)).toEqual({ state: 'new' })
  expect(docs()).toEqual(before)
  for (const patch of [
    { membershipGeneration: undefined },
    { role: 'owner' },
    { actorId: 'fake' },
    { sourceId: 'x' },
    { schemaVersion: 2 }
  ])
    await expect(a.call('source.save', { ...save, ...patch })).rejects.toThrow('INVALID_INPUT')
  await expect(a.call('source.save', { ...save, membershipGeneration: 2 })).rejects.toThrow('FORBIDDEN')
  const review = await bus.call('source.save', save)
  expect(await a.call('source.save', save)).toEqual(review)
  await expect(a.call('source.save', { ...save, title: '改写' })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
  await expect(a.call('source.save', { ...save, membershipGeneration: 2 })).rejects.toThrow('FORBIDDEN')
  expect(await bus.call('source.resolveDraft', key)).toEqual({ state: 'saved', review })
  expect(JSON.stringify(review)).not.toMatch(/draftRef|membershipGeneration|authorId|familyId/)
})

test('T074 写关联失败时来源和回执一起回滚', async () => {
  const { db, session, now, key, save, a, docs } = await fixture()
  const before = docs()
  const broken = service(
    {
      ...db,
      run: (work) =>
        db.run((tx) =>
          work({
            ...tx,
            async insert(id, value) {
              if ('draftRef' in value) throw Error('interrupt')
              await tx.insert(id, value)
            }
          })
        )
    },
    identity({ APPID: appId, OPENID: 'a' }),
    now,
    undefined,
    session
  )
  await expect(broken.call('source.save', save)).rejects.toThrow('interrupt')
  expect(docs()).toEqual(before)
  expect(await a.call('source.resolveDraft', key)).toEqual({ state: 'new' })
})

test.each([1, 2, 3, 4, 5])('T075 第 %i 轮并发保存、分批中断、原号续建与重复领取', async () => {
  const { db, session, now, key, familyId, save, page, tasks, docs } = await fixture()
  const firstAssignment = vi.fn(() => ({}))
  const bus = service(
    db,
    identity({ APPID: appId, OPENID: 'a' }),
    now,
    { firstAssignment, onChange() {} },
    session
  )
  const results = await Promise.allSettled(
    [save, { ...save, operationId: 'race', title: '另一页' }].map((input) => bus.call('source.save', input))
  )
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect(results.find((r) => r.status === 'rejected')?.reason.code).toBe('STALE_VERSION')
  const winner = results.find((r) => r.status === 'fulfilled')!.value
  const homeSchedule = { date: '2026-12-29', time: '19:00', precision: 'minute' as const }
  const claim = {
    familyId,
    sourceId: winner.sourceId,
    operationId: 'join',
    expectedVersion: 1,
    plans: [{ index: 0, homeSchedule }]
  }
  const partial = await bus.call('checklist.claim', claim)
  expect(partial.state).toBe('creating')
  expect(await tasks()).toHaveLength(0)
  const reopened = page(bus)
  const calls = vi.spyOn(bus, 'call')
  expect(await reopened.resolve()).toEqual(winner)
  expect(reopened.claim?.state).toBe('creating')
  expect(calls.mock.calls.some(([cmd]) => cmd === 'checklist.claim')).toBe(false)
  expect(await reopened.submit(reopened.review, 'join')).toBe('ready')
  expect(calls.mock.calls.find(([cmd]) => cmd === 'checklist.claim')?.[1]).toEqual(claim)
  const row = (await tasks()).find(t=>t.sourceFacts?.kind==='meeting')!
  expect(row.checklist?.map(c=>c.title)).toEqual(['穿运动校服','带水壶','带遮阳帽'])
  const caregiverId = (await bus.call('family.roster', { familyId })).caregivers[0].caregiverId
  const target = { familyId, taskId: row.taskId }
  await bus.call('assignment.choose', {
    ...target,
    caregiverId,
    expectedVersion: 1,
    intent: 'firstChoice',
    operationId: 'assign'
  })
  await bus.call('task.setDone', { ...target, done: true, expectedVersion: 0, operationId: 'done' })
  const copies = await Promise.all(
    [claim, { ...claim, operationId: 'again', plans: [] }].map((x) => bus.call('checklist.claim', x))
  )
  expect(copies.every((c) => c.copyId === partial.copyId && c.state === 'ready')).toBe(true)
  expect(await bus.call('source.resolveDraft', key)).toMatchObject({ review: winner, claim: copies[0] })
  expect((await tasks()).find((t) => t.taskId === row.taskId)).toMatchObject({
    homeSchedule,
    done: true,
    responsibleCaregiverId: caregiverId
  })
  expect(firstAssignment).toHaveBeenCalledTimes(2)
  for (const field of ['draftRef', 'reviewedItems', 'copyId'])
    expect(docs().filter((d) => field in d)).toHaveLength(1)
  expect(docs().filter((d) => d.kind === 'task')).toHaveLength(2)
})

test('T075 保存后只预览、旧页竞争、过期重开、同名新卡与跨家公开领取', async () => {
  const { a, b, page, save, familyId, advance, tasks, docs } = await fixture()
  const other = await b.call('session.open', {})
  const left = page(),
    right = page()
  const input = await left.resolve()
  await right.resolve()
  const home = { itemId: 'home', scope: 'home' as const, kind: 'item' as const, title: '晚上装书包' }
  expect(await left.submit({ ...input, reviewedItems: [...input.reviewedItems, home] }, 'preview')).toBe(
    'preview'
  )
  expect(await right.submit(right.review, 'join')).toBe('changed')
  const target = { familyId, sourceId: left.review.sourceId, expectedVersion: 1 }
  const old = await a.call('class.preview', { ...target, operationId: 'p1' })
  expect(await tasks()).toHaveLength(0)
  expect(await left.submit({ ...left.review, title: '春游更正' }, 'preview')).toBe('preview')
  expect(await right.submit({ ...right.review, title: '旧页' }, 'join')).toBe('changed')
  await expect(
    a.call('class.activate', {
      familyId,
      previewRef: old.previewRef,
      operationId: 'stale',
      expectedVersion: 1
    })
  ).rejects.toThrow('STALE_VERSION')
  const preview = await a.call('class.preview', { ...target, expectedVersion: 2, operationId: 'p2' })
  const { classRef } = await a.call('class.activate', {
    familyId,
    previewRef: preview.previewRef,
    operationId: 'publish',
    expectedVersion: 2
  })
  const opened = await b.call('class.open', { classRef })
  expect(opened.list.items).toHaveLength(5)
  expect(JSON.stringify([opened, preview])).not.toMatch(
    /书包|familyId|sourceId|draftRef|spring_card|author|done|caregiver/
  )
  await expect(
    b.call('source.read', { familyId: other.familyId, sourceId: target.sourceId })
  ).rejects.toThrow('FORBIDDEN')
  const copy = { classRef, familyId: other.familyId, operationId: 'other' }
  await b.call('checklist.claim', copy)
  await b.call('checklist.claim', copy)
  expect(await tasks()).toHaveLength(0)
  expect(await tasks(b, other.familyId)).toHaveLength(2)
  expect((await tasks(b, other.familyId)).flatMap(t=>t.checklist??[])).toHaveLength(3)
  const separate = await a.call('source.save', { ...save, draftRef: 'new_card', operationId: 'another' })
  expect(separate.sourceId).not.toBe(target.sourceId)
  expect(docs().filter((d) => d.draftRef)).toHaveLength(2)
  advance(86400000)
  expect(await page().resolve()).toEqual(left.review)
  const unbound = new AiReviewSession(
    a,
    await a.call('session.open', {}),
    { ...card, draftRef: 'expired' },
    () => true,
    () => Date.parse(card.createdAt) + 86400000
  )
  await expect(unbound.resolve()).rejects.toThrow('LINK_UNAVAILABLE')
  expect(await left.submit(left.review, 'join')).toBe('creating')
  expect(await left.submit(left.review, 'join')).toBe('ready')
  const [task] = await tasks()
  await a.call('task.setDone', {
    familyId,
    taskId: task.taskId,
    done: true,
    expectedVersion: 0,
    operationId: 'check'
  })
  expect((await tasks(b, other.familyId)).every((t) => !t.done)).toBe(true)
})

test('T075 切家、同家不同作者、移除与重新入家，旧关联、回执、来源入口均失效', async () => {
  const { a, b, key, save, familyId, tasks, db, now } = await fixture()
  const original = await b.call('session.open', {})
  async function join(index: number) {
    const person = (await a.call('family.roster', { familyId })).caregivers[0]
    const { inviteRef, version } = await a.call('invite.create', {
      familyId,
      caregiverId: person.caregiverId,
      expectedVersion: person.version,
      operationId: 'inv' + index
    })
    await b.call('invite.accept', {
      inviteRef,
      displayName: '家人',
      expectedVersion: version,
      operationId: 'acc' + index
    })
    return b.call('family.select', { familyId, operationId: 'sel' + index })
  }
  const session = await join(1)
  const stale = service(db, identity({ APPID: appId, OPENID: 'b' }), now, undefined, session)
  const { sourceId } = await b.call('source.save', save)
  const claim = { familyId, sourceId, expectedVersion: 1, operationId: 'join' }
  await b.call('checklist.claim', claim)
  await b.call('checklist.claim', claim)
  const denied = async (client: Bus) => {
    await expect(client.call('source.resolveDraft', key)).rejects.toThrow('FORBIDDEN')
    await expect(client.call('source.save', save)).rejects.toThrow('FORBIDDEN')
    await expect(client.call('checklist.claim', claim)).rejects.toThrow('FORBIDDEN')
    await expect(client.call('source.read', { familyId, sourceId })).rejects.toThrow('FORBIDDEN')
  }
  await denied(a)
  await b.call('family.select', { familyId: original.familyId, operationId: 'away' })
  await denied(b)
  await expect(b.call('source.resolveDraft', { ...key, familyId: original.familyId })).rejects.toThrow(
    'FORBIDDEN'
  )
  await b.call('family.select', { familyId, operationId: 'back' })
  const person = (await a.call('family.roster', { familyId })).caregivers[0]
  await a.call('member.remove', {
    familyId,
    caregiverId: person.caregiverId,
    operationId: 'remove',
    expectedVersion: person.version
  })
  await denied(b)
  expect((await join(2)).membershipGeneration).toBe(2)
  await denied(b)
  await denied(stale)
  await expect(b.call('source.resolveDraft', { ...key, membershipGeneration: 2 })).rejects.toThrow(
    'FORBIDDEN'
  )
  await expect(
    b.call('source.save', { ...save, operationId: 'new', membershipGeneration: 2 })
  ).rejects.toThrow('FORBIDDEN')
  expect(JSON.stringify(await tasks(b))).not.toContain(sourceId)
})

test.each(['source.save', 'checklist.claim'] as const)(
  'T075 %s 成功后丢响应，断网再恢复先只读核查，连点不重复',
  async (stage) => {
    const { page, a, tasks } = await fixture()
    let offline = false,
      dropped = false
    const bus: Bus = {
      async call(action, x) {
        if (offline) throw new CommandError('OFFLINE')
        const result = await a.call(action, x)
        if (action === stage && !dropped) {
          dropped = offline = true
          throw new CommandError('CHECK_STATUS')
        }
        return result
      }
    }
    const calls = vi.spyOn(bus, 'call')
    const client = page(bus)
    const input = await client.resolve()
    const run = () => client.submit(input, 'join')
    await expect(run()).rejects.toThrow('OFFLINE')
    expect(await tasks()).toHaveLength(0)
    offline = false
    expect(await Promise.all([run(), run()])).toEqual(['creating', 'creating'])
    expect(await run()).toBe('ready')
    const steps = calls.mock.calls.map(([action]) => action)
    expect(steps[steps.indexOf(stage) + 1]).toBe('source.resolveDraft')
    expect(steps.filter((s) => s === 'source.save')).toHaveLength(1)
    expect(steps).not.toContain('notice.parse')
    expect(await tasks()).toHaveLength(2)
    expect((await tasks()).flatMap(t=>t.checklist??[])).toHaveLength(3)
  }
)

test('T075 迟到的保存结果不展示、不领取，核验断网时禁止保存', async () => {
  const { page, a, tasks } = await fixture()
  let active = true,
    online = false
  const bus: Bus = {
    async call(action, input) {
      if (!online) throw new CommandError('OFFLINE')
      const result = await a.call(action, input)
      if (action === 'source.save') active = false
      return result
    }
  }
  const review = page(bus, () => active)
  await expect(review.resolve()).rejects.toThrow('OFFLINE')
  await expect(review.submit(review.review, 'join')).rejects.toThrow('UNAVAILABLE')
  online = true
  await review.resolve()
  await expect(review.submit(review.review, 'join')).rejects.toThrow('FORBIDDEN')
  expect(review.review.sourceId).toBe('')
  expect(await tasks()).toHaveLength(0)
})

test('T075 PG 两个事务先后读到空关联，后提交者不能用 set 覆盖赢家', async () => {
  const { a, db, session, now, save, docs } = await fixture()
  const winner = await a.call('source.save', save)
  const link = docs().find((d) => d.draftRef)
  // 模拟事务的旧快照。一致性由数据库的唯一插入兜底。
  let stale = true
  const race = service(
    {
      ...db,
      run: (work) =>
        db.run((tx) =>
          work({
            ...tx,
            async get<T>(id: string) {
              const value = await tx.get<T>(id)
              if (stale && (value as typeof link)?.draftRef === link.draftRef) {
                stale = false
                return undefined
              }
              return value
            }
          })
        )
    },
    identity({ APPID: appId, OPENID: 'a' }),
    now,
    undefined,
    session
  )
  await expect(race.call('source.save', { ...save, operationId: 'racer' })).rejects.toThrow('STALE_VERSION')
  expect(
    docs()
      .filter((d) => d.reviewedItems)
      .map((d) => d.sourceId)
  ).toEqual([winner.sourceId])
})

test.each(['once', 'week'] as const)(
  'T076 首页打开 AI 任务，只有已绑定负责人能主动写日历 %s',
  async (repeat) => {
    const { a, save, familyId, tasks, docs } = await fixture()
    const title = repeat === 'once' ? '家长会' : '游泳课'
    const item = { ...save.reviewedItems[0], title, time: '16:30' }
    const { sourceId } = await a.call('source.save', { ...save, reviewedItems: [item] })
    await a.call('checklist.claim', { familyId, sourceId, operationId: 'join', expectedVersion: 1 })
    const [task] = await tasks()
    const target = { familyId, taskId: task.taskId }
    const [dad, mom] = (await a.call('family.roster', { familyId })).caregivers
    await a.call('assignment.choose', {
      ...target,
      caregiverId: dad.caregiverId,
      operationId: 'assign',
      intent: 'firstChoice',
      expectedVersion: 1
    })
    const writer = new CalendarWriter()
    const adapter = vi.fn(async () => 'cancel' as const)
    const [assigned] = await tasks()
    const add = (current = () => true) => writer.add(a, assigned, title, 30, repeat, adapter, current)
    await expect(add()).rejects.toThrow('FORBIDDEN')
    await a.call('caregiver.bindSelf', {
      familyId,
      caregiverId: dad.caregiverId,
      expectedVersion: 1,
      operationId: 'bind'
    })
    let current = true
    const leaving = add(() => current)
    current = false
    await expect(leaving).rejects.toThrow('FORBIDDEN')
    expect(adapter).not.toHaveBeenCalled()
    expect(await Promise.all([add(), add()])).toEqual(['cancel', 'busy'])
    expect(adapter).toHaveBeenCalledExactlyOnceWith({
      title,
      startTime: Date.parse('2026-12-30T16:30:00+08:00') / 1000,
      alarmOffset: 1800,
      alarm: true,
      ...(repeat === 'week' ? { repeatInterval: 'week' } : {})
    })
    expect(docs().some((d) => d.kind === 'reminder')).toBe(false)
    const edited = await a.call('task.edit', {
      ...target,
      expectedVersion: assigned.version,
      operationId: 'edit',
      homeSchedule: { date: '2026-12-31', precision: 'minute', time: '11:00' }
    })
    await expect(add()).rejects.toThrow('STALE_VERSION')
    await a.call('assignment.choose', {
      ...target,
      caregiverId: mom.caregiverId,
      expectedVersion: edited.task.version,
      operationId: 'move',
      intent: 'once'
    })
    await expect(add()).rejects.toThrow('FORBIDDEN')
    expect(
      (await a.call('task.setDone', { ...target, done: true, expectedVersion: 0, operationId: 'done' })).task
        .done
    ).toBe(true)
    expect(adapter).toHaveBeenCalledOnce()
  }
)

test('T076 AI 事项时间未确定，不调用系统日历', async () => {
  const { a, save, familyId, tasks } = await fixture()
  const { sourceId } = await a.call('source.save', { ...save, reviewedItems: [save.reviewedItems[2]] })
  await a.call('checklist.claim', { familyId, sourceId, operationId: 'join', expectedVersion: 1 })
  const [task] = await tasks()
  const [person] = (await a.call('family.roster', { familyId })).caregivers
  const binding = { familyId, caregiverId: person.caregiverId, expectedVersion: 1 }
  await a.call('caregiver.bindSelf', { ...binding, operationId: 'bind' })
  const { task: assigned } = await a.call('assignment.choose', {
    ...binding,
    operationId: 'assign',
    taskId: task.taskId,
    intent: 'once'
  })
  const adapter = vi.fn()
  await expect(new CalendarWriter().add(a, assigned, '家庭待办', 0, 'once', adapter)).rejects.toThrow(
    'REMINDER_UNAVAILABLE'
  )
  expect(adapter).not.toHaveBeenCalled()
})

test('T074 已保存来源的并发编辑也要在写入时比对版本', async () => {
  const { a, save, db, session, now, familyId, key } = await fixture()
  const first = await a.call('source.save', save)
  const newer = await a.call('source.save', { ...first, familyId, title: '已核对', operationId: 'new' })
  let stale = true
  const client = service(
    {
      ...db,
      run: (work) =>
        db.run((tx) =>
          work({
            ...tx,
            async get<T>(id: string) {
              const value = await tx.get<T>(id)
              if (stale && value && typeof value === 'object' && 'reviewedItems' in value) {
                stale = false
                return { ...value, ...first }
              }
              return value
            }
          })
        )
    },
    identity({ APPID: appId, OPENID: 'a' }),
    now,
    undefined,
    session
  )
  await expect(
    client.call('source.save', { ...first, familyId, title: '旧编辑', operationId: 'old' })
  ).rejects.toThrow('STALE_VERSION')
  expect(await a.call('source.resolveDraft', key)).toEqual({ state: 'saved', review: newer })
})

test('T074 来源写入结果未知先查询，不能误领另一页的更新', async () => {
  const { a, page, familyId, tasks } = await fixture()
  const bus: Bus = {
    async call(action, input) {
      const result = await a.call(action, input)
      if (action === 'source.save') {
        const review = result as import('../../packages/contracts/src').Review
        await a.call('source.save', { ...review, familyId, title: '另一页', operationId: 'edit' })
        throw new CommandError('UNAVAILABLE')
      }
      return result
    }
  }
  const p = page(bus)
  expect(await p.submit(await p.resolve(), 'join')).toBe('changed')
  expect(p.review.title).toBe('另一页')
  expect(await tasks()).toHaveLength(0)
})

test.each([
  ['auth deny', 'denied'],
  ['cancel', 'cancel'],
  ['system error', 'failed']
])('T076 微信日历适配器 %s 不代订微信消息', async (errMsg, expected) => {
  const { writeCalendar } = await import('../../apps/miniprogram/src/services/collaboration')
  const event = { title: '家长会', startTime: 1800000000, alarm: true, alarmOffset: 1800 }
  phone.addPhoneCalendar.mockRejectedValueOnce({ errMsg })
  phone.addPhoneRepeatCalendar.mockRejectedValueOnce({ errMsg })
  expect(await writeCalendar(event)).toBe(expected)
  expect(await writeCalendar({ ...event, title: '游泳课', repeatInterval: 'week' })).toBe(expected)
  expect(phone.addPhoneCalendar).toHaveBeenLastCalledWith(event)
  expect(phone.addPhoneRepeatCalendar).toHaveBeenLastCalledWith({
    ...event,
    title: '游泳课',
    repeatInterval: 'week'
  })
  expect(phone.requestSubscribeMessage).not.toHaveBeenCalled()
})

test('T074 未来时间不能延长未保存卡片的有效期', async () => {
  const { a, session, now } = await fixture()
  expect(
    () => new AiReviewSession(a, session, { ...card, createdAt: '2027-12-29T00:59:00Z' }, () => true, now)
  ).toThrow('LINK_UNAVAILABLE')
})
