import { expect, test, vi } from 'vitest'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'
import { Store, initialData } from '../../apps/miniprogram/src/services/mock/store'
import type { ReviewItem, Write } from '../../packages/contracts/src'

const familyId = 'A'
const key = { familyId, draftRef: 'trip_a', membershipGeneration: 1 }
const rows: ReviewItem[] = [
  { itemId: 'm', title: '集合', kind: 'meeting', date: '2026-12-30', time: '07:50', place: '学校东门', scope: 'public' },
  { itemId: 'h', title: '妈妈装书包', kind: 'item', scope: 'home' }
]
const first = { ...key, operationId: 'save', title: '春游', revision: 0, reviewedItems: rows }
function setup(store = new Store(initialData([]))) {
  const runtime = new Runtime()
  runtime.delay = 1
  const bus = createSchedule(runtime, [], undefined, undefined, store)
  return { runtime, bus, store }
}

test('AI-04 重开同卡，两页首次保存仅建立一个来源', async () => {
  const { bus, store } = setup()
  await bus.call('source.save', first)
  await expect(bus.call('source.save', { ...first, operationId: 'again' })).rejects.toThrow('STALE_VERSION')
  expect(store.data.sources).toHaveLength(1)
})

test('AI-04 首次绑定严格成对，普通入口兼容，查询只读，持久化失败不留下半份关联', async () => {
  const legacy = { ...initialData([]), draftLinks: undefined }
  const persist = vi.fn().mockImplementationOnce(() => { throw Error('storage') })
  const { bus, store } = setup(new Store(legacy, persist))
  expect(await bus.call('session.open', {})).toMatchObject({ membershipGeneration: 1 })
  expect(await bus.call('family.select', { familyId, operationId: 'pick' })).toMatchObject({ membershipGeneration: 1 })
  expect(await bus.call('source.resolveDraft', key)).toEqual({ state: 'new' })
  for (const patch of [{ draftRef: undefined }, { membershipGeneration: undefined }, { membershipGeneration: 0 },
    { revision: 1 }, { sourceId: 's' }, { authorId: 'fake' }, { draftRef: 'a'.repeat(129) }]) {
    await expect(bus.call('source.save', { ...first, ...patch })).rejects.toThrow('INVALID_INPUT')
  }
  await expect(bus.call('source.resolveDraft', { ...key, actorId: 'fake' } as typeof key)).rejects.toThrow('INVALID_INPUT')
  expect(persist).not.toHaveBeenCalled()
  await expect(bus.call('source.save', first)).rejects.toThrow('storage')
  expect(await bus.call('source.resolveDraft', key)).toEqual({ state: 'new' })
  expect(store.data.sources).toHaveLength(0)
  const review = await bus.call('source.save', first)
  expect(await bus.call('source.save', first)).toEqual(review)
  await expect(bus.call('source.save', { ...first, title: '换参' })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
  const restarted = setup(new Store(structuredClone(store.data)))
  expect(await restarted.bus.call('source.resolveDraft', key)).toEqual({ state: 'saved', review })
  expect(JSON.stringify(review)).not.toMatch(/draftRef|membershipGeneration|authorId/)
})

test('AI-05 旧引用、来源编号、预览和操作回执不能跨账号或重新入家复用', async () => {
  const { bus, runtime } = setup()
  const source = await bus.call('source.save', first)
  const target = { familyId, sourceId: source.sourceId, expectedVersion: 1 }
  const preview = { ...target, operationId: 'preview' }
  const claim = { ...target, operationId: 'claim' }
  await bus.call('class.preview', preview)
  await bus.call('checklist.claim', claim)
  runtime.actor = 'mock-grandma'
  await expect(bus.call('source.resolveDraft', key)).rejects.toThrow('FORBIDDEN')
  await expect(bus.call('source.save', first)).rejects.toThrow('FORBIDDEN')
  runtime.actor = 'mock-b'
  await expect(bus.call('source.resolveDraft', { ...key, familyId: 'B' })).rejects.toThrow('FORBIDDEN')
  runtime.actor = 'mock-owner'
  const member = runtime.memberships.find(m => m.actorId === runtime.actor)!
  member.state = 'removed'
  await expect(bus.call('source.resolveDraft', key)).rejects.toThrow('FORBIDDEN')
  member.state = 'active'
  member.membershipGeneration++
  for (const membershipGeneration of [1, 2]) {
    await expect(bus.call('source.resolveDraft', { ...key, membershipGeneration })).rejects.toThrow('FORBIDDEN')
    await expect(bus.call('source.save', { ...first, membershipGeneration })).rejects.toThrow('FORBIDDEN')
  }
  await expect(bus.call('source.read', { familyId, sourceId: source.sourceId })).rejects.toThrow('FORBIDDEN')
  await expect(bus.call('class.preview', preview)).rejects.toThrow('FORBIDDEN')
  await expect(bus.call('checklist.claim', claim)).rejects.toThrow('FORBIDDEN')
  await expect(bus.call('source.save', { ...source, familyId, operationId: 'edit' })).rejects.toThrow('FORBIDDEN')
  const list = await bus.call('schedule.list', { familyId })
  expect(JSON.stringify(list)).not.toContain('reviewSourceId')
})

test('AI-05 同名不同引用独立，预览不领取，B 家仅能领取公开行', async () => {
  const { bus, runtime, store } = setup()
  const saved = await bus.call('source.save', first)
  await bus.call('source.save', { ...first, draftRef: 'trip_2', operationId: 'other' })
  const target = { familyId, expectedVersion: 1, sourceId: saved.sourceId }
  const preview = await bus.call('class.preview', { ...target, operationId: 'preview' })
  expect(preview.list.items).toHaveLength(1)
  expect(store.data.copies).toHaveLength(0)
  const { classRef } = await bus.call('class.activate', { familyId, previewRef: preview.previewRef, expectedVersion: 1, operationId: 'activate' })
  runtime.actor = 'mock-b'
  const card = await bus.call('class.open', { classRef })
  expect(JSON.stringify([card, preview, classRef])).not.toMatch(/trip_a|妈妈|书包|mock-owner|familyId|draftRef|sourceId|done/)
  await bus.call('checklist.claim', { familyId: 'B', classRef, operationId: 'copy' })
  await bus.call('source.save', { ...first, familyId: 'B', draftRef: 'trip_b' })
  expect(store.data.sources).toHaveLength(3)
  expect(store.data.tasks).toMatchObject([{ familyId: 'B', done: false, title: '春游', sourceFacts: {kind:'meeting'} }])
})

vi.mock('@tarojs/taro', () => ({ default: {} }))
const payload = { schemaVersion: 1, draftRef: key.draftRef, createdAt: '2026-12-29T01:00:00Z',
  notice: { title: '春游', items: [{ title: '带水壶', kind: 'item', date: '2026-12-30' }] } }
const now = Date.parse(payload.createdAt) + 60000
async function page(ctx: ReturnType<typeof setup>, current = () => true, clock = () => now) {
  const { AiReviewSession } = await import('../../apps/miniprogram/src/services/ai-review')
  return new AiReviewSession(ctx.bus, ctx.runtime.session(), payload, current, clock)
}

test('AI-04 未确认只读，过期仅恢复已保存版本，预览不领取，两个页面竞争需重新核对', async () => {
  const ctx = setup()
  const call = vi.spyOn(ctx.bus, 'call')
  const a = await page(ctx), b = await page(ctx)
  const left = await a.resolve(), right = await b.resolve()
  expect(ctx.store.data.sources).toHaveLength(0)
  const expired = await page(ctx, undefined, () => now + 86400000)
  await expect(expired.resolve()).rejects.toThrow('LINK_UNAVAILABLE')
  expect(await a.submit({ ...left, title: '先保存' }, 'preview')).toBe('preview')
  expect(ctx.store.data.tasks).toHaveLength(0)
  expect(await b.submit({ ...right, title: '后保存' }, 'join')).toBe('changed')
  expect(b.review.title).toBe('先保存')
  expect(ctx.store.data.copies).toHaveLength(0)
  expect(await expired.resolve()).toEqual(b.review)
  expect(await b.submit({ ...b.review, title: '改版' }, 'preview')).toBe('preview')
  expect(await a.submit({ ...a.review, title: '旧页面' }, 'join')).toBe('changed')
  expect(a.review).toMatchObject({ title: '改版', revision: 2 })
  expect(call.mock.calls.some(([cmd]) => cmd === 'notice.parse')).toBe(false)
})

test.each(['source.save', 'checklist.claim'])('AI-04 %s 响应丢失先查询，重开不重领，保留分工和进度', async stage => {
  const ctx = setup()
  const { bus, runtime, store } = ctx
  const call = vi.spyOn(bus, 'call')
  const a = await page(ctx)
  const edited = { ...await a.resolve(), title: '已修改' }
  if (stage === 'checklist.claim') await a.submit(edited, 'preview')
  runtime.nextWrite = 'loseReply'
  expect(await a.submit(a.review.sourceId ? a.review : edited, 'join')).toBe('ready')
  const steps = call.mock.calls.map(([cmd]) => cmd)
  expect(steps[steps.indexOf(stage as 'source.save'|'checklist.claim') + 1]).toBe('source.resolveDraft')
  const taskId = store.data.tasks[0].taskId
  await bus.call('assignment.choose', { familyId, taskId, expectedVersion: 1, caregiverId: 'mom', intent: 'firstChoice', operationId: 'assign' })
  await bus.call('task.setDone', { familyId, taskId, done: true, expectedVersion: 0, operationId: 'done' })
  const b = await page(ctx)
  expect(await b.resolve()).toMatchObject({ title: '已修改' })
  expect(b.claim?.state).toBe('ready')
  expect(await b.submit(b.review, 'join')).toBe('ready')
  expect(store.data.tasks).toMatchObject([{ taskId, done: true, responsibleCaregiverId: 'mom' }])
  expect(store.data.copies).toHaveLength(1)
  for (const action of ['source.save','checklist.claim'])
    expect(call.mock.calls.filter(([cmd]) => cmd === action)).toHaveLength(1)
})

test('AI-04 断网不领取，保存与领取分别同号重试，连点只提交一次', async () => {
  const ctx = setup()
  const call = vi.spyOn(ctx.bus, 'call')
  const a = await page(ctx)
  const review = await a.resolve()
  ctx.runtime.online = false
  await expect(a.submit(review, 'join')).rejects.toThrow('OFFLINE')
  expect(call.mock.calls.some(([cmd]) => cmd === 'source.save')).toBe(false)
  ctx.runtime.online = true
  ctx.runtime.nextWrite = 'fail'
  await expect(a.submit(review, 'join')).rejects.toThrow('OFFLINE')
  await a.submit(review, 'preview')
  ctx.runtime.nextWrite = 'fail'
  await expect(a.submit(a.review, 'join')).rejects.toThrow('OFFLINE')
  expect(ctx.store.data.tasks).toHaveLength(0)
  await Promise.all([a.submit(a.review, 'join'), a.submit(a.review, 'join')])
  const inputs = (action: 'source.save' | 'checklist.claim') =>
    call.mock.calls.filter(([cmd]) => cmd === action).map(([,input]) => input as Write)
  const saves = inputs('source.save'), claims = inputs('checklist.claim')
  expect(saves).toEqual([saves[0], saves[0]])
  expect(claims).toEqual([claims[0], claims[0]])
  expect(saves[0].operationId).not.toBe(claims[0].operationId)
  expect(ctx.store.data.tasks).toHaveLength(1)
})

test('AI-05 失联禁止提交，切换会话丢弃迟到查询和写入，URL 和日志不含私人内容', async () => {
  const ctx = setup()
  let active = true
  const a = await page(ctx, () => active)
  ctx.runtime.online = false
  await expect(a.resolve()).rejects.toThrow('OFFLINE')
  await expect(a.submit(a.review, 'join')).rejects.toThrow()
  ctx.runtime.online = true
  const late = a.resolve()
  active = false
  await expect(late).rejects.toThrow('FORBIDDEN')
  expect(ctx.store.data.sources).toHaveLength(0)
  active = true
  const b = await page(ctx)
  const review = await b.resolve()
  const pending = b.submit(review, 'join')
  ctx.runtime.actor = 'mock-grandma'
  active = false
  await expect(pending).rejects.toThrow('FORBIDDEN')
  expect(ctx.store.data.tasks).toHaveLength(0)
  const { readFileSync } = await import('node:fs')
  for (const file of ['pages/review/index.tsx', 'services/ai-review.ts', 'services/mock/source.ts', 'pages/preview/index.tsx']) {
    const code = readFileSync('apps/miniprogram/src/' + file, 'utf8')
    expect(code).not.toMatch(/console\.|(?:url|path):[^\n]*(?:draftRef|actorId|familyId|reviewedItems|payload)/)
  }
})

test('AI-05 同账号切家后拒绝恢复与保存，切回可读原来源', async () => {
  const { runtime, bus } = setup()
  runtime.memberships.push({ ...runtime.memberships[0], familyId: 'B' })
  const review = await bus.call('source.save', first)
  await bus.call('family.select', { familyId: 'B', operationId: 'switch' })
  const other = { ...key, familyId: 'B' }
  await expect(bus.call('source.resolveDraft', key)).rejects.toThrow('FORBIDDEN')
  await expect(bus.call('source.resolveDraft', other)).rejects.toThrow('FORBIDDEN')
  await expect(bus.call('source.save', { ...first, ...other })).rejects.toThrow('FORBIDDEN')
  await bus.call('family.select', { familyId, operationId: 'back' })
  expect(await bus.call('source.resolveDraft', key)).toMatchObject({ review })
})

function disconnectAfterCommit(ctx: ReturnType<typeof setup>) {
  const commit = ctx.store.commit.bind(ctx.store)
  vi.spyOn(ctx.store, 'commit').mockImplementationOnce((db, family) => {
    commit(db, family)
    ctx.runtime.online = false
  })
}

test('AI-04 写入后查询也断网，恢复先查再续领，不重写来源', async () => {
  const ctx = setup()
  const a = await page(ctx)
  const review = await a.resolve()
  const calls = vi.spyOn(ctx.bus, 'call')
  disconnectAfterCommit(ctx)
  ctx.runtime.nextWrite = 'loseReply'
  await expect(a.submit(review, 'join')).rejects.toThrow()
  expect(ctx.store.data.tasks).toHaveLength(0)
  ctx.runtime.online = true
  expect(await a.submit(review, 'join')).toBe('ready')
  expect(calls.mock.calls.filter(([cmd]) => cmd === 'source.save')).toHaveLength(1)
  expect(ctx.store.data.tasks).toHaveLength(1)
})

test('AI-04 创建中只查进度，未就绪不报成功，过期后不首次提交', async () => {
  const ctx = setup()
  let time = now
  const a = await page(ctx, undefined, () => time)
  const initial = await a.resolve()
  time += 86400000
  await expect(a.submit(initial, 'join')).rejects.toThrow('LINK_UNAVAILABLE')
  expect(ctx.store.data.sources).toHaveLength(0)
  const review = await ctx.bus.call('source.save', first)
  await ctx.bus.call('checklist.claim', { familyId, sourceId: review.sourceId, operationId: 'c', expectedVersion: 1 })
  ctx.store.data.copies[0].state = 'creating'
  expect(await ctx.bus.call('schedule.list', { familyId })).toMatchObject({ groups: [] })
  const b = await page(ctx)
  await b.resolve()
  const calls = vi.spyOn(ctx.bus, 'call')
  expect(await b.submit(b.review, 'join')).toBe('creating')
  ctx.store.data.copies[0].state = 'ready'
  expect(await b.submit(b.review, 'join')).toBe('ready')
  expect(calls.mock.calls.some(([cmd]) => cmd === 'checklist.claim')).toBe(false)
})

test('AI-04 同一已保存来源在另一页加入后，旧编辑页只能打开已有副本', async () => {
  const ctx = setup()
  await ctx.bus.call('source.save', first)
  const a = await page(ctx), b = await page(ctx)
  const left = await a.resolve(), right = await b.resolve()
  expect(await a.submit(left, 'join')).toBe('ready')
  expect(await b.submit({ ...right, title: '覆盖原来源' }, 'join')).toBe('ready')
  expect(ctx.store.data.sources[0].title).toBe('春游')
})

test.each([1,2,3,4,5])('AI-04 两个页面同时加入不同编辑，第 %i 轮只有首份生效', async () => {
  const ctx = setup()
  const a = await page(ctx), b = await page(ctx)
  const [left, right] = await Promise.all([a.resolve(), b.resolve()])
  const calls = vi.spyOn(ctx.bus, 'call')
  const states = await Promise.all([
    a.submit({ ...left, title: '甲' }, 'join'),
    b.submit({ ...right, title: '乙' }, 'join')
  ])
  expect(states.sort()).toEqual(['changed', 'ready'])
  expect(ctx.store.data.sources).toHaveLength(1)
  expect(ctx.store.data.copies).toHaveLength(1)
  expect(ctx.store.data.tasks).toHaveLength(1)
  expect(a.review).toEqual(b.review)
  expect(calls.mock.calls.filter(([action]) => action === 'source.save')).toHaveLength(2)
  expect(calls.mock.calls.filter(([action]) => action === 'checklist.claim')).toHaveLength(1)
})

test('AI-04 查询中断后重试保留编辑行标识，不因字段顺序而再次保存', async () => {
  const ctx = setup()
  const a = await page(ctx)
  const review = await a.resolve()
  const itemId = review.reviewedItems[0].itemId
  const changed = { ...review, reviewedItems: [{ itemId, scope: 'public' as const, title: '装水壶',
    kind: 'item' as const, date: '2026-12-29' }] }
  disconnectAfterCommit(ctx)
  ctx.runtime.nextWrite = 'loseReply'
  await expect(a.submit(changed,'join')).rejects.toThrow('OFFLINE')
  ctx.runtime.online = true
  expect(await a.submit(changed, 'join')).toBe('ready')
  expect(ctx.store.data.sources[0].revision).toBe(1)
  expect(ctx.store.data.tasks).toMatchObject([{ title: '装水壶', sourceItemId: itemId }])
})

test('AI-05 旧页面即使未收到切换通知，也不能以同家庭新账号提交未保存内容', async () => {
  const ctx = setup()
  const a = await page(ctx)
  const review = await a.resolve()
  ctx.runtime.actor = 'mock-grandma'
  await expect(a.submit(review, 'join')).rejects.toThrow('FORBIDDEN')
  expect(ctx.store.data.sources).toHaveLength(0)
})

test('AI-04 编辑提交在失联后重试，服务端改版时先核对，不覆盖新版本', async () => {
  const ctx = setup()
  const a = await page(ctx)
  const input = await a.resolve()
  await a.submit(input, 'preview')
  const original = a.review
  disconnectAfterCommit(ctx)
  ctx.runtime.nextWrite = 'loseReply'
  await expect(a.submit({ ...original, title: '编辑后' }, 'join')).rejects.toThrow('OFFLINE')
  ctx.runtime.online = true
  await ctx.bus.call('source.save', { ...original, title: '最新版本', revision: 2, operationId: 'other', familyId })
  expect(await a.submit({ ...original, title: '编辑后' }, 'join')).toBe('changed')
  expect(a.review).toMatchObject({ title: '最新版本', revision: 3 })
  expect(ctx.store.data.copies).toHaveLength(0)
})
