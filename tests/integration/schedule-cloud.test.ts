import { expect, test } from 'vitest'
import { CommandError, type Bus, type Schedule, type Session } from '../../packages/contracts/src'
import { service, identity } from '../../cloudfunctions/family/core/cloudbase'
import { HomeState } from '../../apps/miniprogram/src/pages/home/state'
import { scan } from '../../cloudfunctions/maintenance/reminders'
import cases from '../../specs/001-family-schedule/contracts/cases.json'
import { uploads } from '../../cloudfunctions/maintenance/uploads'

import { setup } from './schedule-fixture'
const open = (b: Bus) => b.call('session.open', {})
const list = (b: Bus, familyId: string) => b.call('schedule.list', { familyId }) as Promise<Schedule>
const create = (familyId: string, id: string) => ({
  familyId,
  operationId: 'new-' + id,
  localItemId: id,
  title: '带水壶'
})
test('T018 可信身份、首次并发初始化、切家和伪造参数', async () => {
  expect(() => identity({ APPID: 'other', OPENID: 'a' })).toThrow('FORBIDDEN')
  expect(() => identity({})).toThrow('FORBIDDEN')
  const { a, b } = setup(),
    [one, two] = await Promise.all([open(a), open(a)])
  expect(one).toEqual(two)
  expect(one.actorId).not.toBe('a')
  await open(b)
  await expect(b.call('family.select', { familyId: one.familyId, operationId: 'sel' })).rejects.toThrow(
    'FORBIDDEN'
  )
  await expect(a.call('session.open', { actorId: 'b' } as never)).rejects.toThrow('INVALID_INPUT')
})
test('T019 22–23 首写、同号冲突、回执、越权和跨日', async () => {
  const { a, b, advance } = setup(),
    { familyId } = await open(a),
    other = await open(b)
  const input = create(familyId, 'a22')
  const results = await Promise.all([
    a.call('task.create', input),
    a.call('task.create', { ...input, operationId: 'next' })
  ])
  expect(results[0].task).toEqual(results[1].task)
  const { taskId } = results[0].task
  await expect(a.call('task.create', { ...input, title: '改写' })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
  await expect(a.call('task.create', { ...input, copyId: 'bogus', operationId: 'other' })).rejects.toThrow(
    'FORBIDDEN'
  )
  await expect(b.call('schedule.list', { familyId })).rejects.toThrow('FORBIDDEN')
  await expect(
    b.call('task.edit', {
      familyId: other.familyId,
      taskId,
      title: '改写',
      operationId: 'edit',
      expectedVersion: 1
    })
  ).rejects.toThrow('FORBIDDEN')
  const edit = { familyId, taskId, title: '改好', operationId: 'edit', expectedVersion: 1 }
  await a.call('task.edit', edit)
  await expect(a.call('task.edit', { ...edit, operationId: 'old' })).rejects.toThrow('STALE_VERSION')
  expect(
    (await a.call('operation.status', { familyId, operationId: input.operationId, targetId: 'a22' }))?.task
      .title
  ).toBe('改好')
  for (const id of ['b', 'c'])
    await a.call('task.create', {
      ...create(familyId, id),
      homeSchedule: { precision: 'day', date: '2026-12-30' }
    })
  const { scope, viewRevision, remaining } = await list(a, familyId)
  expect(remaining).toBe(1)
  const cached = () => a.call('schedule.list', { familyId, knownScope: scope, knownRevision: viewRevision })
  expect(await cached()).not.toHaveProperty('groups')
  advance(86400000)
  expect(await cached()).toMatchObject({ remaining: 2, groups: [{ day: '2026-12-30' }, { day: 'overdue' }] })
})
test('T020 06–07 连续操作、断网、回滚与重试', async () => {
  const { a } = setup(),
    session = await open(a),
    { familyId } = session
  for (const id of ['a', 'b']) await a.call('task.create', create(familyId, id))
  let fail = false
  const h = new HomeState(
    {
      call(action, args) {
        if (fail) throw new CommandError('OFFLINE')
        return a.call(action, args)
      }
    },
    session,
    () => {}
  )
  await h.refresh()
  const ids = () => h.view!.groups[0].tasks.map((x) => x.taskId)
  const [x, y] = ids()
  fail = true
  const attempt = h.toggle(x)
  expect(h.remaining).toBe(1)
  await attempt
  expect(h.remaining).toBe(2)
  fail = false
  await h.retry(x)
  expect(h.remaining).toBe(1)
  await h.toggle(y)
  expect(h.remaining).toBe(0)
  await h.toggle(y)
  expect(h.remaining).toBe(1)
  expect(ids()).toEqual([x, y])
})

const spring = [
  { kind: 'meeting', title: '集合', date: '2026-12-30', time: '07:50', place: '学校东门' },
  { kind: 'deadline', title: '签好春游回执', date: '2026-12-29', time: '21:00' },
  { kind: 'item', title: '穿运动校服', date: '2026-12-30' },
  { kind: 'item', title: '带水壶和遮阳帽', date: '2026-12-30' }
] as const
function source(familyId: string, operationId = 'save') {
  return {
    familyId,
    operationId,
    title: '春游',
    revision: 0,
    reviewedItems: spring.map((x, i) => ({ ...x, itemId: 'r' + i, scope: 'public' as const }))
  }
}
test('T034–036 08 私人来源、核对快照、批量中断与重试', async () => {
  const { a, b } = setup(),
    { familyId } = await open(a),
    other = await open(b)
  const x = source(familyId)
  const rows: import('../../packages/contracts/src').ReviewItem[] = [
    ...x.reviewedItems,
    { itemId: 'home', title: '晚上装书包', kind: 'item', scope: 'home' }
  ]
  const { sourceId } = await a.call('source.save', { ...x, reviewedItems: rows })
  await expect(b.call('source.read', { familyId: other.familyId, sourceId })).rejects.toThrow('FORBIDDEN')
  const base = { familyId, sourceId, expectedVersion: 1 }
  const preview = await a.call('class.preview', { ...base, operationId: 'p' })
  expect(preview.list.items).toHaveLength(4)
  expect(JSON.stringify(preview.list)).not.toContain('装书包')
  const cancel = { familyId, previewRef: preview.previewRef, expectedVersion: 1, operationId: 'cancel' }
  await a.call('class.cancel', cancel)
  await expect(a.call('class.activate', { ...cancel, operationId: 'activate' })).rejects.toThrow(
    'LINK_UNAVAILABLE'
  )
  const claim = { ...base, operationId: 'join' }
  expect((await a.call('checklist.claim', claim)).state).toBe('creating')
  expect((await list(a, familyId)).groups).toHaveLength(0)
  const ready = await a.call('checklist.claim', claim)
  expect(ready.state).toBe('ready')
  const rowsSaved = (await list(a, familyId)).groups.flatMap((g) => g.tasks)
  expect(rowsSaved).toHaveLength(3)
  expect(rowsSaved.flatMap((t) => t.checklist ?? [])).toHaveLength(2)
  expect(rowsSaved.find((t) => t.title === '晚上装书包')?.sourceFacts?.privateNote).toBe(true)
  expect((await a.call('checklist.claim', { ...claim, operationId: 'again' })).copyId).toBe(ready.copyId)
})
test.each([1, 2, 3, 4, 5])('09–10 第 %i 轮 重复/并发/中断、旧版不变和跨家隔离', async () => {
  const { a, b, docs } = setup(),
    { familyId } = await open(a),
    other = await open(b)
  const x = source(familyId)
  for (let i = 0; i < 5; i++) x.reviewedItems.push({ ...x.reviewedItems[2], itemId: 'more' + i })
  const { sourceId } = await a.call('source.save', x)
  async function share(version: number) {
    const base = { familyId, expectedVersion: version }
    const { previewRef } = await a.call('class.preview', { ...base, sourceId, operationId: 'p' + version })
    await expect(b.call('class.open', { classRef: previewRef })).rejects.toThrow('LINK_UNAVAILABLE')
    return (await a.call('class.activate', { ...base, previewRef, operationId: 'send' + version })).classRef
  }
  const classRef = await share(1)
  await a.call('source.save', { ...x, sourceId, revision: 1, title: '新版', operationId: 'rev' })
  const next = await share(2)
  expect((await b.call('class.open', { classRef })).list.title).toBe('春游')
  const request = { familyId: other.familyId, classRef, operationId: 'join' }
  await expect(b.call('checklist.claim', { ...request, familyId })).rejects.toThrow('FORBIDDEN')
  const first = await b.call('checklist.claim', request)
  expect(first.state).toBe('creating')
  const result = await Promise.all([
    b.call('checklist.claim', request),
    b.call('checklist.claim', { ...request, operationId: 'again', classRef: next })
  ])
  expect(result.every((x) => x.copyId === first.copyId)).toBe(true)
  expect((await b.call('checklist.claim', request)).state).toBe('ready')
  expect(docs().filter((x) => x.task)).toHaveLength(2)
  expect(docs().flatMap((x) => x.task?.checklist ?? [])).toHaveLength(7)
  const task = (await list(b, other.familyId)).groups[0].tasks[0]
  await b.call('task.setDone', {
    familyId: other.familyId,
    taskId: task.taskId,
    expectedVersion: 0,
    done: true,
    operationId: 'done'
  })
  await b.call('checklist.claim', request)
  expect((await list(b, other.familyId)).remaining).toBe(0)
  expect((await list(a, familyId)).groups).toHaveLength(0)
})
test('13、14、24 两孩同名、筛选、独立打卡与重新添加', async () => {
  const { a } = setup(),
    { familyId } = await open(a)
  const child = (nickname: string, operationId: string) =>
    a.call('child.save', { familyId, expectedVersion: 0, nickname, operationId })
  await child('大宝', 'c1')
  const { children, caregivers } = await child('二宝', 'c2')
  const caregiverId = caregivers[1].caregiverId
  for (const { childId } of children)
    await a.call('task.create', { ...create(familyId, childId), title: '穿运动校服', childId, caregiverId })
  const [one, two] = children
  const filter = (childId: string) => a.call('schedule.list', { familyId, childId }) as Promise<Schedule>
  const task = (await filter(one.childId)).groups[0].tasks[0]
  expect(task.caregiverLabel).toBe('妈妈')
  await a.call('task.setDone', {
    familyId,
    taskId: task.taskId,
    done: true,
    expectedVersion: 0,
    operationId: 'done'
  })
  expect((await filter(one.childId)).remaining).toBe(0)
  expect((await filter(two.childId)).remaining).toBe(1)
  await a.call('child.remove', { familyId, childId: one.childId, expectedVersion: 1, operationId: 'del' })
  const next = await child('大宝', 'other')
  expect((await filter(next.children[1].childId)).groups).toHaveLength(0)
  expect((await list(a, familyId)).groups[0].tasks[0]).toMatchObject({ done: true, caregiverLabel: '妈妈' })
  await expect(
    a.call('child.save', {
      familyId,
      operationId: 'bad',
      nickname: '名字',
      expectedVersion: 0,
      avatar: 'wxfile://fake'
    })
  ).rejects.toThrow('INVALID_INPUT')
})
test.each([1, 2, 3, 4, 5])('11–12 第 %i 轮 一次接受、移除、旧入口、原分工和同名重加', async () => {
  const { a, b, c, advance } = setup(),
    { familyId } = await open(a)
  await open(b)
  await open(c)
  const person = (await a.call('family.roster', { familyId })).caregivers[0]
  const x = { familyId, caregiverId: person.caregiverId, expectedVersion: 1, operationId: 'inv' }
  const { task } = await a.call('task.create', { ...create(familyId, 'a'), caregiverId: x.caregiverId })
  const { inviteRef, version } = await a.call('invite.create', x)
  const accept = { inviteRef, expectedVersion: version, displayName: '爸爸', operationId: 'accept' }
  expect(await b.call('invite.inspect', { inviteRef })).toEqual({ state: 'pending', version })
  await expect(list(b, familyId)).rejects.toThrow('FORBIDDEN')
  const races = await Promise.allSettled([b.call('invite.accept', accept), c.call('invite.accept', accept)])
  expect(races.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  const guest = races[0].status === 'fulfilled' ? b : c
  await guest.call('invite.accept', accept)
  await guest.call('family.select', { familyId, operationId: 'change' })
  const row = (await list(guest, familyId)).groups[0].tasks[0]
  expect(row.responsibleCaregiverId).toBe(x.caregiverId)
  await guest.call('task.setDone', {
    familyId,
    taskId: task.taskId,
    expectedVersion: 0,
    done: true,
    operationId: 'tick'
  })
  const joined = (await a.call('family.roster', { familyId })).caregivers[0]
  await a.call('member.remove', { ...x, operationId: 'rm', expectedVersion: joined.version })
  await expect(list(guest, familyId)).rejects.toThrow('FORBIDDEN')
  await expect(guest.call('invite.accept', accept)).rejects.toThrow('LINK_UNAVAILABLE')
  const added = await a.call('caregiver.save', {
    familyId,
    label: '爸爸',
    operationId: 'other',
    expectedVersion: 0
  })
  const again = (await list(a, familyId)).groups[0].tasks[0]
  expect(again.done).toBe(true)
  expect(again.responsibleCaregiverId).toBeUndefined()
  const link = await a.call('invite.create', {
    ...x,
    caregiverId: added.caregivers[1].caregiverId,
    operationId: 'otherInvite'
  })
  advance(86400001)
  await expect(guest.call('invite.inspect', { inviteRef: link.inviteRef })).rejects.toThrow(
    'LINK_UNAVAILABLE'
  )
})
test.each(cases.slice(14, 21))('$id 单次提醒并发扫描', async ({ input, expect: expected }) => {
  const { db, a, b, advance, now } = setup(),
    mode = input.reminder
  const { familyId } = await open(a)
  const { caregiverId } = (await a.call('family.roster', { familyId })).caregivers[0]
  const x = { familyId, caregiverId, expectedVersion: 1, operationId: 'bind' }
  let actor = a
  if (mode === 'removed') {
    await open(b)
    const { inviteRef } = await a.call('invite.create', x)
    await b.call('invite.accept', {
      inviteRef,
      expectedVersion: 1,
      displayName: '爸爸',
      operationId: 'accept'
    })
    await b.call('family.select', { familyId, operationId: 'switch' })
    actor = b
  } else if (mode !== 'label-only') await a.call('caregiver.bindSelf', x)
  const { task } = await a.call('task.create', {
    ...create(familyId, 'a'),
    caregiverId,
    homeSchedule: { precision: 'minute', date: '2026-12-29', time: '10:00' }
  })
  const y = {
    familyId,
    taskId: task.taskId,
    operationId: 'on',
    expectedVersion: 1,
    generation: 0,
    fireAt: now() + 1800000,
    templateKey: 'once' as const
  }
  if (mode === 'label-only')
    await expect(actor.call('reminder.options', { familyId, taskId: task.taskId })).rejects.toThrow(
      'FORBIDDEN'
    )
  else await actor.call('reminder.enable', { ...y, authorization: mode === 'denied' ? 'denied' : 'accepted' })
  const target = { familyId, taskId: task.taskId, operationId: 'stop' }
  if (mode === 'disabled') await a.call('reminder.disable', { ...target, expectedVersion: 1, generation: 1 })
  if (mode === 'done') await a.call('task.setDone', { ...target, done: true, expectedVersion: 0 })
  if (mode === 'reassigned')
    await a.call('assignment.choose', { ...target, caregiverId: null, intent: 'once', expectedVersion: 1 })
  if (mode === 'removed') await a.call('member.remove', { ...x, expectedVersion: 2, operationId: 'remove' })
  advance(1800000)
  let sends = 0
  const run = () =>
    scan(
      db,
      async () => {
        sends++
        throw Error('unknown')
      },
      now
    )
  await Promise.all([run(), run()])
  await run()
  expect(sends).toBe(expected.sends)
})
test('05 指定用户取图一次，超时中断及删除补偿', async () => {
  const { db, now, advance, docs } = setup()
  const files = uploads(db, now)
  const { uploadId } = await files.prepare('a')
  await expect(files.take('b', uploadId)).rejects.toThrow('FORBIDDEN')
  const row = await files.take('a', uploadId)
  await expect(files.take('a', uploadId)).rejects.toThrow('FORBIDDEN')
  const original = db.run
  db.run = async () => {
    throw Error()
  }
  await files.finish(row)
  db.run = original
  expect(docs()).toHaveLength(1)
  await files.prepare('a')
  advance(301000)
  await files.sweep()
  expect(docs()).toHaveLength(0)
})

test('慢请求期间跳过自动轮询，移除后清屏并重取当前家庭', async () => {
  const { a } = setup(),
    session = await open(a)
  let count = 0,
    denied = false,
    reloads = 0
  const home = new HomeState(
    {
      call(k, x) {
        count++
        if (denied) throw new CommandError('FORBIDDEN')
        return a.call(k, x)
      }
    },
    session,
    () => {},
    () => reloads++
  )
  await Promise.all([home.refresh(), home.poll(), home.poll()])
  expect(count).toBe(1)
  expect(home.view).toBeDefined()
  denied = true
  await home.poll()
  expect(home.view).toBeUndefined()
  expect(reloads).toBe(1)
})
test('本人领取中断后即使原稿已修改也只续建最初核对的事项', async () => {
  const { a } = setup(),
    { familyId } = await open(a)
  const initial = source(familyId)
  initial.reviewedItems.push({ ...initial.reviewedItems[2], itemId: 'extra' })
  const { sourceId } = await a.call('source.save', initial)
  const x = { sourceId, familyId, expectedVersion: 1, operationId: 'mine' }
  expect((await a.call('checklist.claim', x)).state).toBe('creating')
  await a.call('source.save', { ...source(familyId, 'change'), sourceId, revision: 1 })
  expect((await a.call('checklist.claim', x)).state).toBe('ready')
  const rows = (await list(a, familyId)).groups.flatMap((g) => g.tasks)
  expect(rows).toHaveLength(2)
  expect(rows.flatMap((t) => t.checklist ?? []).map((c) => c.itemId)).toEqual(['r2', 'r3', 'extra'])
})

test('身份变化在同一事务通知交接和记忆扩展，重放不重复通知', async () => {
  const { db, now } = setup(),
    events: string[] = []
  const client = (name: string) =>
    service(db, identity({ APPID: 'wx48d26c4c06bdfdbe', OPENID: name }), now, {
      firstAssignment: () => ({}),
      onChange: () => {},
      onMembership: async (tx, m) => {
        expect(await tx.get(m.actorId)).toBeDefined()
        events.push(m.state + ':' + m.membershipGeneration)
      }
    })
  const a = client('owner'),
    b = client('guest')
  const { familyId } = await open(a)
  await open(b)
  const { caregiverId } = (await a.call('family.roster', { familyId })).caregivers[0]
  const { inviteRef } = await a.call('invite.create', {
    caregiverId,
    familyId,
    operationId: 'first',
    expectedVersion: 1
  })
  const accept = { inviteRef, displayName: '家人', operationId: 'accept', expectedVersion: 1 }
  await b.call('invite.accept', accept)
  await b.call('invite.accept', accept)
  await a.call('member.remove', { caregiverId, familyId, operationId: 'remove', expectedVersion: 2 })
  expect(events).toEqual(['active:1', 'removed:1'])
})
test('24 小时后状态回执过期，重放仍按家庭归属键唯一', async () => {
  const { a, advance } = setup(),
    { familyId } = await open(a)
  const x = create(familyId, 'expiry')
  const original = await a.call('task.create', x)
  advance(86400001)
  expect(
    await a.call('operation.status', { familyId, targetId: x.localItemId, operationId: x.operationId })
  ).toBeNull()
  expect((await a.call('task.create', x)).task.taskId).toBe(original.task.taskId)
})

test('006 并发首次建家以唯一插入裁决，切家和接受邀请均先锁家再锁账号', async () => {
  const { a, b, locks, inserts, client } = setup()
  const [one, two, other] = await Promise.all([open(a), open(a), open(b)])
  expect(one).toEqual(two)
  expect(inserts.filter((x) => x === one.actorId)).toHaveLength(1)
  const { familyId } = one
  const { caregivers } = await a.call('family.roster', { familyId })
  const { inviteRef } = await a.call('invite.create', {
    familyId,
    caregiverId: caregivers[1].caregiverId,
    expectedVersion: 1,
    operationId: 'invite'
  })
  const accept = { inviteRef, operationId: 'take', expectedVersion: 1, displayName: '小米' }
  await expect(client('absent').call('invite.accept', accept)).rejects.toThrow('LINK_UNAVAILABLE')
  locks.length = 0
  await Promise.all([
    b.call('family.select', { familyId: other.familyId, operationId: 'switch' }),
    b.call('invite.accept', accept)
  ])
  expect(locks).toEqual(['home', 'account', 'home', 'account'])
  expect(await open(b)).toMatchObject({ familyId: other.familyId, familyIds: [other.familyId, familyId] })
  await expect(
    client('a', { ...one, membershipGeneration: 0 }).call('family.roster', { familyId })
  ).rejects.toThrow('FORBIDDEN')
})

test('006 身份原子创建、跳过与绑定竞争、邀请保护', async () => {
  const { a, b, rollback } = setup(),
    { familyId } = await open(a)
  const x = { familyId },
    w = { ...x, operationId: 'add', expectedVersion: 0, label: ' 小姨 ' }
  expect(await a.call('family.identity', x)).toMatchObject({ state: 'prompt' })
  rollback()
  await expect(a.call('caregiver.createSelf', w)).rejects.toThrow('ROLLBACK')
  const { caregivers } = await a.call('family.roster', x)
  expect(caregivers).toHaveLength(2)
  const dad = { familyId, caregiverId: caregivers[0].caregiverId, operationId: 'dad', expectedVersion: 1 }
  await a.call('invite.create', dad)
  await expect(a.call('caregiver.bindSelf', { ...dad, operationId: 'bind' })).rejects.toThrow('FORBIDDEN')
  await expect(
    a.call('caregiver.bindSelf', {
      ...dad,
      caregiverId: caregivers[1].caregiverId,
      operationId: 'bind',
      expectedVersion: 3
    })
  ).rejects.toThrow('STALE_VERSION')
  await expect(b.call('caregiver.createSelf', w)).rejects.toThrow('FORBIDDEN')
  await expect(a.call('caregiver.createSelf', { ...w, actorId: 'other' } as never)).rejects.toThrow(
    'INVALID_INPUT'
  )
  const task = await a.call('task.create', create(familyId, 'before'))
  await Promise.allSettled([
    a.call('caregiver.createSelf', w),
    a.call('family.skipIdentity', { familyId, operationId: 'skip', expectedVersion: 1 })
  ])
  expect(await a.call('family.identity', x)).toMatchObject({ state: 'bound' })
  expect((await a.call('caregiver.createSelf', w)).caregivers.map((c) => c.label)).toEqual([
    '爸爸',
    '妈妈',
    '小姨'
  ])
  expect(JSON.stringify(await list(a, familyId))).toContain(task.task.taskId)
})

test('006 指定邀请两人竞争、同号重试、旧卡、权限、迟到取消', async () => {
  const { a, b, c, loseReply } = setup(),
    { familyId } = await open(a)
  const s = await open(b)
  await open(c)
  const { caregivers } = await a.call('family.roster', { familyId })
  const caregiverId = caregivers[1].caregiverId
  const w = { familyId, expectedVersion: 1, operationId: 'create', caregiverId }
  await expect(b.call('invite.create', w)).rejects.toThrow('FORBIDDEN')
  await a.call('task.create', { ...create(familyId, 'trip'), caregiverId })
  loseReply()
  await expect(a.call('invite.create', w)).rejects.toThrow('CHECK_STATUS')
  const { inviteId, inviteRef } = await a.call('invite.create', w)
  const q = { inviteRef }
  expect(await b.call('invite.inspect', q)).toEqual({ state: 'pending', version: 1 })
  expect(await b.call('invite.open', q)).toEqual({
    mode: 'targeted',
    targetLabel: '妈妈',
    state: 'pending',
    version: 1,
    expiresAt: expect.any(Number)
  })
  expect(JSON.stringify(await a.call('invite.manage', { familyId }))).not.toContain(inviteRef)
  const join = { inviteRef, operationId: 'join', expectedVersion: 1 }
  await expect(b.call('invite.join', { ...join, actorId: 'fake' } as never)).rejects.toThrow('INVALID_INPUT')
  const [yes, no] = await Promise.allSettled([
    b.call('invite.join', join),
    c.call('invite.accept', { ...join, displayName: '别人' })
  ])
  expect(yes.status).toBe('fulfilled')
  expect(no.status).toBe('rejected')
  expect(await b.call('invite.join', join)).toEqual({ state: 'accepted', familyId })
  await expect(b.call('invite.join', { ...join, displayName: '假冒' })).rejects.toThrow(
    'IDEMPOTENCY_CONFLICT'
  )
  expect(await b.call('invite.inspect', q)).toEqual({ state: 'accepted', familyId })
  expect((await open(b)).familyId).toBe(s.familyId)
  expect(JSON.stringify(await list(a, familyId))).toContain(caregiverId)
  await expect(
    a.call('invite.cancel', { familyId, inviteId, operationId: 'late', expectedVersion: 1 })
  ).rejects.toThrow('LINK_UNAVAILABLE')
  await expect(a.call('invite.create', w)).rejects.toThrow('LINK_UNAVAILABLE')
})

test('006 通用申请 24 小时截止、维护失败重跑、旧接口不能提前入家', async () => {
  const { a, b, c, docs, now, db, advance, rollback } = setup(),
    { familyId } = await open(a)
  await open(b)
  await open(c)
  const make = (operationId: string) =>
    a.call('invite.createGeneral', { familyId, operationId, expectedVersion: 0 })
  const { inviteId, inviteRef } = await make('g')
  const x = {
    inviteRef,
    operationId: 'apply',
    expectedVersion: 1,
    requestedLabel: '阿姨',
    displayName: '私有昵称'
  }
  await expect(b.call('invite.apply', { ...x, actorId: 'c' } as never)).rejects.toThrow('INVALID_INPUT')
  await expect(
    b.call('invite.accept', { inviteRef, displayName: '假', operationId: 'old', expectedVersion: 1 })
  ).rejects.toThrow('LINK_UNAVAILABLE')
  advance(86399999)
  await b.call('invite.apply', x)
  await expect(list(b, familyId)).rejects.toThrow('FORBIDDEN')
  await expect(c.call('invite.open', { inviteRef })).rejects.toThrow('LINK_UNAVAILABLE')
  advance(1)
  await expect(
    a.call('invite.decide', {
      familyId,
      inviteId,
      operationId: 'ok',
      expectedVersion: 2,
      decision: { kind: 'create', label: '阿姨' }
    })
  ).rejects.toThrow()
  expect(await b.call('invite.open', { inviteRef })).toEqual({ state: 'ended' })
  const fresh = await make('fresh')
  await b.call('invite.apply', {
    ...x,
    inviteRef: fresh.inviteRef,
    operationId: 'fresh',
    displayName: '新申请'
  })
  const { sweepInvites } = await import('../../cloudfunctions/maintenance/invites')
  rollback()
  await expect(sweepInvites(db, now())).rejects.toThrow()
  await sweepInvites(db, now())
  expect(JSON.stringify(docs())).not.toContain('私有昵称')
  expect((await a.call('invite.manage', { familyId })).reviewing).toBe(1)
  advance(86400000)
  await sweepInvites(db, now())
  await expect(b.call('invite.open', { inviteRef })).rejects.toThrow('LINK_UNAVAILABLE')
})

test.each([false, true].flatMap((g) => [0, 1, 2, 3].map((mask) => ({ g, mask }))))(
  '006 家庭邀请选项 $g $mask 隔离、逐项失效和旧卡',
  async ({ g, mask }) => {
    const { a, b, docs } = setup(),
      { familyId } = await open(a)
    await open(b)
    const q = { familyId },
      w = { familyId, expectedVersion: 0, operationId: 'family' }
    const rev = docs().find((h) => h.roster).agentRevision
    await a.call('family.saveProfile', { ...w, name: '幸福之家', avatar: 'kid' })
    expect(docs().find((h) => h.roster).agentRevision).toBe(rev)
    await expect(b.call('family.profile', q)).rejects.toThrow('FORBIDDEN')
    const { children, caregivers } = await a.call('child.save', {
      ...w,
      operationId: 'child',
      nickname: '小米'
    })
    const preview = await a.call('invite.previewIntro', q)
    expect(preview).toMatchObject({
      headline: '一起照顾小米',
      note: '幸福之家 · 家庭日程',
      childrenVersion: 1,
      profileVersion: 1
    })
    const intro = { ...(mask & 1 ? { profileVersion: 1 } : {}), ...(mask & 2 ? { childrenVersion: 1 } : {}) }
    const make = (params: object) =>
      g
        ? a.call('invite.createGeneral', { ...w, operationId: 'i', ...params })
        : a.call('invite.create', {
            familyId,
            caregiverId: caregivers[1].caregiverId,
            operationId: 'i',
            expectedVersion: 1,
            ...params
          })
    await expect(make({ intro: { headline: '伪造' } })).rejects.toThrow('INVALID_INPUT')
    await expect(make({ intro: { childrenVersion: 3 } })).rejects.toThrow('STALE_VERSION')
    const { inviteRef } = await make(mask ? { intro } : {})
    await expect(make(mask ? {} : { intro: { childrenVersion: 1 } })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
    const read = async () => JSON.stringify(await b.call('invite.open', { inviteRef }))
    const value = await read()
    expect(value.includes('小米')).toBe(!!(mask & 2))
    expect(value.includes('幸福之家')).toBe(!!(mask & 1))
    expect(value).not.toContain('kid')
    expect(value).not.toContain(familyId)
    if (!g) expect(await b.call('invite.inspect', { inviteRef })).toEqual({ state: 'pending', version: 1 })
    await a.call('child.save', {
      ...w,
      operationId: 'child2',
      expectedVersion: 1,
      childId: children[0].childId,
      nickname: '小满'
    })
    expect(await read()).not.toContain('小米')
    expect((await read()).includes('幸福之家')).toBe(!!(mask & 1))
    await a.call('family.saveProfile', { ...w, operationId: 'family2', expectedVersion: 1, name: null })
    expect(await read()).not.toContain('幸福之家')
  }
)

test('006 本人资料仅本人可写，管理员不能代改头像、删除自己或公开家庭名称', async () => {
  const { a, b, docs } = setup(),
    { familyId } = await open(a)
  await open(b)
  const { caregivers } = await a.call('family.roster', { familyId })
  const w = { familyId, operationId: 'bind', expectedVersion: 1, caregiverId: caregivers[0].caregiverId }
  await a.call('caregiver.bindSelf', w)
  await expect(a.call('member.remove', { ...w, expectedVersion: 2, operationId: 'remove' })).rejects.toThrow(
    'FORBIDDEN'
  )
  const x = { ...w, caregiverId: caregivers[1].caregiverId, operationId: 'invite' }
  const { inviteRef } = await a.call('invite.create', x)
  await b.call('invite.join', { inviteRef, operationId: 'join', expectedVersion: 1, avatar: 'mom' })
  await b.call('family.select', { familyId, operationId: 'here' })
  const edit = { ...x, operationId: 'edit', expectedVersion: 2 }
  await expect(a.call('caregiver.save', { ...edit, avatar: 'dad', label: '母亲' })).rejects.toThrow(
    'FORBIDDEN'
  )
  await b.call('caregiver.profile', { ...edit, displayName: '小甜' })
  const { caregivers: after } = await a.call('caregiver.save', { ...edit, expectedVersion: 3, label: '母亲' })
  expect(after[1]).toMatchObject({ displayName: '小甜', avatar: 'mom' })
  expect(JSON.stringify(docs().filter((r) => r.kind === 'receipt'))).not.toContain('小甜')
  await a.call('family.saveProfile', { familyId, operationId: 'save', expectedVersion: 0, name: '快乐小屋' })
  const source = await a.call('source.save', {
    familyId,
    operationId: 'src',
    revision: 0,
    title: '快乐小屋',
    reviewedItems: [
      {
        scope: 'public',
        itemId: 'k',
        title: '出发',
        kind: 'meeting',
        date: '2026-12-30',
        time: '08:00',
        place: '东门'
      }
    ]
  })
  await expect(
    a.call('class.preview', {
      familyId,
      operationId: 'preview',
      sourceId: source.sourceId,
      expectedVersion: 1
    })
  ).rejects.toThrow('REVIEW_REQUIRED')
})

test.each([1, 2, 3, 4, 5])('006 SC-004 五类竞争、两家同时加入和切家删除 %i', async (n) => {
  const { a, b, c, client, loseReply, docs } = setup()
  const d = client('d'),
    e = client('e'),
    f = client('f')
  const [sa, sb, sc] = await Promise.all([a, b, c, d, e, f].map(open))
  const familyId = sa.familyId
  const { caregivers } = await a.call('family.roster', { familyId })
  const createInvite = (index: number, operationId: string) =>
    a.call('invite.create', {
      familyId,
      operationId,
      caregiverId: caregivers[index].caregiverId,
      expectedVersion: 1
    })
  const { inviteRef } = await createInvite(0, 'father')
  const input = { inviteRef, expectedVersion: 1, operationId: 'yes' }
  const first = await Promise.allSettled([d.call('invite.join', input), e.call('invite.join', input)])
  expect(first.filter((v) => v.status === 'fulfilled')).toHaveLength(1)
  const mom = await createInvite(1, 'mother')
  const take = () => b.call('invite.join', { ...input, inviteRef: mom.inviteRef })
  const cancel = () =>
    a.call('invite.cancel', { familyId, operationId: 'cancel', inviteId: mom.inviteId, expectedVersion: 1 })
  const both = await Promise.allSettled(n % 2 ? [take(), cancel()] : [cancel(), take()])
  expect(both.filter((v) => v.status === 'fulfilled')).toHaveLength(1)
  const make = async (bus: Bus, id: string, op: string) =>
    bus.call('invite.createGeneral', { familyId: id, operationId: op, expectedVersion: 0 })
  const g = await make(a, familyId, 'gen')
  const apply = { inviteRef: g.inviteRef, operationId: 'general', expectedVersion: 1, requestedLabel: '爷爷' }
  const replies = await Promise.all([f.call('invite.apply', apply), f.call('invite.apply', apply)])
  expect(replies[0]).toEqual(replies[1])
  await expect(f.call('invite.apply', { ...apply, requestedLabel: '叔叔' })).rejects.toThrow(
    'IDEMPOTENCY_CONFLICT'
  )
  const grant = () =>
    a.call('invite.decide', {
      familyId,
      inviteId: g.inviteId,
      operationId: 'grant',
      expectedVersion: 2,
      decision: { kind: 'create', label: '爷爷' }
    })
  const stop = () =>
    f.call('invite.withdraw', { inviteRef: g.inviteRef, operationId: 'stop', expectedVersion: 2 })
  const race = await Promise.allSettled(n % 2 ? [grant(), stop()] : [stop(), grant()])
  expect(race.filter((v) => v.status === 'fulfilled')).toHaveLength(1)
  expect((await f.call('invite.open', { inviteRef: g.inviteRef })).state).toBe(n % 2 ? 'accepted' : 'ended')
  const y = { familyId: sb.familyId, operationId: 'new', expectedVersion: 0 }
  loseReply()
  await expect(b.call('invite.createGeneral', y)).rejects.toThrow('CHECK_STATUS')
  const gg = await b.call('invite.createGeneral', y)
  expect((await b.call('invite.manage', { familyId: sb.familyId })).items).toHaveLength(1)
  const other = await make(c, sc.familyId, 'c')
  await Promise.all(
    [gg, other].map((j) =>
      d.call('invite.apply', { ...apply, inviteRef: j.inviteRef, operationId: j.inviteId })
    )
  )
  await Promise.all(
    (
      [
        [b, sb, gg],
        [c, sc, other]
      ] as const
    ).map(([bus, s, card]) =>
      bus.call('invite.decide', {
        familyId: s.familyId,
        inviteId: card.inviteId,
        operationId: 'allow',
        expectedVersion: 2,
        decision: { kind: 'create', label: '舅舅' }
      })
    )
  )
  const ds = await open(d)
  expect(new Set(ds.familyIds)).toEqual(new Set([ds.familyId, familyId, sb.familyId, sc.familyId]))
  const remove = {
    familyId,
    caregiverId: caregivers[0].caregiverId,
    operationId: 'remove',
    expectedVersion: 2
  }
  await Promise.allSettled([
    d.call('family.select', { familyId, operationId: 'go' }),
    a.call('member.remove', remove)
  ])
  expect((await open(d)).familyIds).not.toContain(familyId)
  expect((await d.call('family.directory', { familyId: ds.familyId })).map((x) => x.familyId)).not.toContain(
    familyId
  )
  expect(
    docs()
      .find((h) => h.roster && h.familyId === familyId)
      .roster.caregivers.filter((p: any) => p.label === '爷爷')
  ).toHaveLength(n % 2)
})

test('006 清理前失权，延后清理不覆盖改派和打卡', async () => {
  const { retireLinks } = await import('../../cloudfunctions/maintenance/retire')
  const { db, a, b, docs } = setup()
  const { familyId } = await open(a)
  await open(b)
  const [first, other] = (await a.call('family.roster', { familyId })).caregivers
  const { task } = await a.call('task.create', {
    ...create(familyId, 'cleanup'),
    caregiverId: first.caregiverId
  })
  const { inviteRef } = await a.call('invite.create', {
    familyId,
    caregiverId: first.caregiverId,
    expectedVersion: first.version,
    operationId: 'send'
  })
  await b.call('invite.accept', { inviteRef, expectedVersion: 1, displayName: '小满', operationId: 'join' })
  await b.call('family.select', { familyId, operationId: 'switch' })
  const bound = (await a.call('family.roster', { familyId })).caregivers[0]
  await a.call('member.remove', {
    familyId,
    caregiverId: bound.caregiverId,
    expectedVersion: bound.version,
    operationId: 'remove'
  })
  await expect(list(b, familyId)).rejects.toThrow('FORBIDDEN')
  const current = (await list(a, familyId)).groups[0].tasks[0]
  const target = { familyId, taskId: task.taskId }
  await a.call('assignment.choose', {
    ...target,
    expectedVersion: current.version,
    caregiverId: other.caregiverId,
    intent: 'once',
    operationId: 'replace'
  })
  await a.call('task.setDone', { ...target, expectedVersion: 0, done: true, operationId: 'tick' })
  await retireLinks(db)
  expect(docs().find((r) => r.task?.taskId === task.taskId).task).toMatchObject({
    responsibleCaregiverId: other.caregiverId,
    done: true
  })
  expect(docs().some((r) => r.kind === 'retire')).toBe(false)
})
test.each([1, 2, 3, 4, 5])('006 SC-004 第 %i 轮 双人接受、重复申请、审批撤回、取消与断网恢复', async (n) => {
  for (const mode of ['two', 'repeat', 'withdraw', 'cancel', 'lost']) {
    const { a, b, c, loseReply } = setup(),
      { familyId } = await open(a)
    const guest = await open(b)
    await open(c)
    const person = (await a.call('family.roster', { familyId })).caregivers[1]
    const caregiverId = person.caregiverId
    await a.call('task.create', { ...create(familyId, 'trip'), caregiverId })
    if (mode === 'repeat' || mode === 'withdraw') {
      const make = (operationId: string) =>
        a.call('invite.createGeneral', { operationId, familyId, expectedVersion: 0 })
      const { inviteId, inviteRef } = await make('invite'),
        other = await make('other')
      const apply = { inviteRef, requestedLabel: '亲人', operationId: 'apply', expectedVersion: 1 }
      await Promise.all([b.call('invite.apply', apply), b.call('invite.apply', apply)])
      await expect(
        b.call('invite.apply', { ...apply, operationId: 'other', inviteRef: other.inviteRef })
      ).rejects.toThrow()
      await expect(b.call('invite.apply', { ...apply, requestedLabel: '换名' })).rejects.toThrow()
      const decide = () =>
        a.call('invite.decide', {
          familyId,
          inviteId,
          expectedVersion: 2,
          operationId: 'approve',
          decision: { kind: 'create', label: '亲人' }
        })
      const stop = () => b.call('invite.withdraw', { inviteRef, expectedVersion: 2, operationId: 'withdraw' })
      const out =
        mode === 'repeat'
          ? [await decide()]
          : await Promise.allSettled(n % 2 ? [decide(), stop()] : [stop(), decide()])
      if (mode === 'withdraw')
        expect(out.filter((v) => 'status' in v && v.status === 'fulfilled')).toHaveLength(1)
      const count = mode === 'repeat' || n % 2 ? 1 : 0
      expect(
        (await a.call('family.roster', { familyId })).caregivers.filter((p) => p.label === '亲人')
      ).toHaveLength(count)
      expect((await open(b)).familyIds.includes(familyId)).toBe(!!count)
    } else {
      const { inviteId, inviteRef } = await a.call('invite.create', {
        familyId,
        operationId: 'invite',
        caregiverId,
        expectedVersion: 1
      })
      const x = { inviteRef, operationId: 'accept', expectedVersion: 1 }
      const join = () => b.call('invite.join', x)
      if (mode === 'lost') {
        loseReply()
        await expect(join()).rejects.toThrow('CHECK_STATUS')
        await join()
        await expect(b.call('invite.join', { ...x, displayName: '换人' })).rejects.toThrow(
          'IDEMPOTENCY_CONFLICT'
        )
      } else {
        const race = () =>
          mode === 'two'
            ? c.call('invite.join', x)
            : a.call('invite.cancel', { familyId, inviteId, operationId: 'cancel', expectedVersion: 1 })
        const out = await Promise.allSettled(n % 2 ? [join(), race()] : [race(), join()])
        expect(out.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
      }
      const joined = (await Promise.all([open(b), open(c)])).filter((s) => s.familyIds.includes(familyId))
      expect(joined).toHaveLength(mode === 'cancel' && !(n % 2) ? 0 : 1)
      const p = (await a.call('family.roster', { familyId })).caregivers.find(
        (p) => p.caregiverId === caregiverId
      )!
      expect(p.memberRef).toEqual(joined[0]?.actorId)
    }
    expect((await open(b)).familyId).toBe(guest.familyId)
    const tasks = (await list(a, familyId)).groups.flatMap((g) => g.tasks)
    expect(tasks).toHaveLength(1)
    expect(tasks[0].responsibleCaregiverId).toBe(caregiverId)
  }
})
test('006 并行加入两个家庭与删除切换交错，保留另家成员关系，旧页无权', async () => {
  const { a, b, c } = setup()
  const [one, two, other] = await Promise.all([open(a), open(b), open(c)])
  async function make(bus: Bus, s: Session) {
    const familyId = s.familyId
    const { caregiverId } = (await bus.call('family.roster', { familyId })).caregivers[1]
    return bus.call('invite.create', { familyId, caregiverId, expectedVersion: 1, operationId: 'invite' })
  }
  const cards = await Promise.all([make(a, one), make(c, other)])
  await Promise.all(
    cards.map(({ inviteRef }, i) =>
      b.call('invite.join', { inviteRef, operationId: 'join' + i, expectedVersion: 1 })
    )
  )
  expect([...(await open(b)).familyIds].sort()).toEqual([one.familyId, two.familyId, other.familyId].sort())
  const { familyId } = one
  const person = (await a.call('family.roster', { familyId })).caregivers[1]
  await Promise.allSettled([
    b.call('family.select', { familyId, operationId: 'select' }),
    a.call('member.remove', {
      familyId,
      caregiverId: person.caregiverId,
      expectedVersion: person.version,
      operationId: 'remove'
    })
  ])
  await expect(list(b, familyId)).rejects.toThrow('FORBIDDEN')
  expect([...(await open(b)).familyIds].sort()).toEqual([two.familyId, other.familyId].sort())
})
test('006 SC-005 春游回执同步，跨家庭重领隔离，临时代接撤销不改变长期偏好', async () => {
  const { a, b, c, client } = setup()
  const { familyId } = await open(a),
    other = await open(b)
  await open(c)
  const x = source(familyId)
  const s = await a.call('source.save', {
    ...x,
    reviewedItems: [...x.reviewedItems, { itemId: 'bag', title: '晚上装书包', kind: 'item', scope: 'home' }]
  })
  const base = { familyId, sourceId: s.sourceId, expectedVersion: 1 }
  const card = await a.call('class.preview', { ...base, operationId: 'preview', disclosureVersion: 1 })
  expect(JSON.stringify(card.list)).not.toContain('装书包')
  expect(card.list.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ time: '07:50', place: '学校东门' }),
      expect.objectContaining({ time: '21:00', date: '2026-12-29' })
    ])
  )
  const { classRef } = await a.call('class.activate', {
    familyId,
    previewRef: card.previewRef,
    expectedVersion: 1,
    operationId: 'share'
  })
  const own = { ...base, operationId: 'own' }
  const take = { familyId: other.familyId, classRef, operationId: 'other', disclosureVersion: 1 as const }
  await a.call('checklist.claim', own)
  await a.call('checklist.claim', own)
  await b.call('checklist.claim', take)
  await b.call('checklist.claim', take)
  const rows = async (bus: Bus, id = familyId) => (await list(bus, id)).groups.flatMap((g) => g.tasks)
  const receipt = async (bus: Bus, id = familyId) =>
    (await rows(bus, id)).find((t) => t.sourceFacts?.kind === 'deadline')!
  const target = await receipt(a)
  const mom = (await a.call('family.roster', { familyId })).caregivers.find((r) => r.label === '妈妈')!
  await a.call('assignment.choose', {
    familyId,
    taskId: target.taskId,
    caregiverId: mom.caregiverId,
    expectedVersion: target.version,
    intent: 'once',
    operationId: 'assign'
  })
  const { inviteRef } = await a.call('invite.create', {
    familyId,
    caregiverId: mom.caregiverId,
    expectedVersion: mom.version,
    operationId: 'invite'
  })
  await c.call('invite.join', { inviteRef, operationId: 'join', expectedVersion: 1 })
  await c.call('family.select', { familyId, operationId: 'home' })
  expect((await receipt(c)).responsibleCaregiverId).toBe(mom.caregiverId)
  await c.call('task.setDone', {
    familyId,
    taskId: target.taskId,
    expectedVersion: 0,
    operationId: 'checked',
    done: true
  })
  await a.call('checklist.claim', { ...own, operationId: 'own-again' })
  await b.call('checklist.claim', { ...take, operationId: 'other-again' })
  expect(await receipt(a)).toMatchObject({
    taskId: target.taskId,
    done: true,
    responsibleCaregiverId: mom.caregiverId
  })
  expect((await receipt(b, other.familyId)).done).toBe(false)
  expect(JSON.stringify(await rows(b, other.familyId))).not.toContain('装书包')
  const { task } = await a.call('task.create', {
    familyId,
    localItemId: 'ride',
    title: '接孩子',
    homeSchedule: { date: '2026-12-30', time: '16:30', precision: 'minute' },
    operationId: 'ride'
  })
  const memory = () => a.call('memory.explain', { familyId })
  const before = await memory()
  const grandpa = client('grandpa')
  const ride = { familyId, taskId: task.taskId }
  const draft = await a.call('help.prepare', {
    ...ride,
    instruction: '在东门等',
    operationId: 'hp',
    expectedVersion: task.version
  })
  const { ref } = await a.call('help.activate', {
    previewRef: draft.previewRef,
    expectedVersion: draft.version,
    operationId: 'ha'
  })
  await grandpa.call('help.respond', { ref, operationId: 'offer', displayAlias: '爷爷', willing: true })
  const read = async () => (await rows(a)).find((t) => t.taskId === task.taskId)!
  const requestId = (await read()).handoffId!
  const p = await a.call('help.review', { ...ride, requestId }),
    r = p.offers[0]
  await a.call('help.confirm', {
    familyId,
    requestId,
    expectedVersion: p.version,
    detailsVersion: p.detailsVersion,
    matchCode: r.matchCode,
    verified: true,
    responseId: r.responseId,
    responseVersion: r.version,
    operationId: 'yes'
  })
  expect(JSON.stringify(await grandpa.call('help.detail', { ref }))).toContain('在东门等')
  await a.call('help.revoke', {
    familyId,
    requestId,
    expectedVersion: (await read()).help!.version,
    operationId: 'stop'
  })
  await expect(grandpa.call('help.detail', { ref })).rejects.toThrow()
  expect((await memory()).policies).toEqual(before.policies)
  expect((await memory()).records).toEqual(before.records)
})
