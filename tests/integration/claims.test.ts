import { expect, test, vi } from 'vitest'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'
import { Store, initialData } from '../../apps/miniprogram/src/services/mock/store'
import type { Bus } from '../../packages/contracts/src'

async function rows(bus: Bus, familyId: string) {
  const result = await bus.call('schedule.list', { familyId })
  if (!('groups' in result)) throw Error()
  return result.groups.flatMap(g => g.tasks)
}
async function setup() {
  const store = new Store(initialData([]))
  const firstAssignment = vi.fn(() => ({}))
  function member(actor: Runtime['actor']) {
    const runtime = new Runtime()
    runtime.actor = actor
    return { runtime, bus: createSchedule(runtime, [], { firstAssignment, onChange() {} }, undefined, store) }
  }
  const a = member('mock-owner').bus
  const b = member('mock-b')
  const other = member('mock-b-member')
  const familyId = 'A'
  const source = await a.call('source.save',{ familyId, operationId:'save', revision:0, title:'春游清单',
    reviewedItems: [
      { title:'集合', kind:'meeting', date:'2026-12-30', time:'07:50', place:'学校东门', itemId:'m', scope:'public' },
      { title:'晚上装书包', kind:'item', itemId:'p', scope:'home' }
    ] })
  async function publish(expectedVersion: number) {
    const preview = await a.call('class.preview', { familyId, operationId:'p'+expectedVersion,
      sourceId:source.sourceId, expectedVersion })
    await expect(a.call('class.open',{ classRef:preview.previewRef })).rejects.toThrow('LINK_UNAVAILABLE')
    const { classRef } = await a.call('class.activate',{ familyId, operationId:'s'+expectedVersion,
      previewRef:preview.previewRef, expectedVersion })
    expect((await b.bus.call('class.open',{ classRef })).list).toEqual(preview.list)
    return classRef
  }
  return { a,b,other,source,store,publish,firstAssignment }
}
test('001-08 自用领回与改版重领保留进度，旧卡独立', async () => {
  const { a,b,source,publish,store } = await setup()
  const familyId = 'A'
  const copy = await a.call('checklist.claim',{ familyId, operationId:'self', sourceId:source.sourceId, expectedVersion:1 })
  const task = (await rows(a,'A')).find(t => t.sourceItemId === 'm')!
  await a.call('task.setDone',{ familyId, taskId:task.taskId, done:true, expectedVersion:0, operationId:'done' })
  const old = await publish(1)
  await a.call('source.save',{ ...source, familyId, operationId:'edit', title:'新版清单' })
  const latest = await publish(2)
  for (const classRef of [old, latest]) {
    expect(await a.call('checklist.claim',{ familyId, operationId:classRef, classRef })).toMatchObject({ copyId:copy.copyId, alreadyClaimed:true })
  }
  expect(store.data.copies.length).toBe(1)
  expect((await rows(a,'A')).find(t => t.taskId === task.taskId)?.done).toBe(true)
  expect((await b.bus.call('class.open',{ classRef:old })).list.title).toBe('春游清单')
  expect((await b.bus.call('class.open',{ classRef:latest })).list.title).toBe('新版清单')
})
test.each([1,2,3,4,5])('001-09 同家并发、失败与响应丢失后同号续领 第 %i 轮', async () => {
  const { b,other,store,publish,firstAssignment } = await setup()
  const classRef = await publish(1)
  const input = { familyId:'B', operationId:'claim', classRef }
  b.runtime.nextWrite = 'fail'
  await expect(b.bus.call('checklist.claim',input)).rejects.toThrow('OFFLINE')
  expect(store.data.copies).toHaveLength(0)
  const [one,two] = await Promise.all([b.bus.call('checklist.claim',input),other.bus.call('checklist.claim',input)])
  expect(one.copyId).toBe(two.copyId)
  b.runtime.nextWrite = 'loseReply'
  await expect(b.bus.call('checklist.claim',{ ...input,operationId:'retry' })).rejects.toThrow('CHECK_STATUS')
  expect((await b.bus.call('checklist.claim',{ ...input,operationId:'retry' })).copyId).toBe(one.copyId)
  expect(firstAssignment).toHaveBeenCalledOnce()
  expect(store.data.copies).toHaveLength(1)
  expect(await rows(b.bus,'B')).toHaveLength(1)
  expect((await b.bus.call('class.open',{ classRef })).claimed).toBe(true)
})
test('001-10 两家隔离、无效卡不暴露家庭、跨家访问拒绝', async () => {
  const { a,b,source,publish } = await setup()
  const classRef = await publish(1)
  const input = { familyId:'A', classRef, operationId:'claim' }
  const copy = await a.call('checklist.claim',input)
  const task = (await rows(a,'A'))[0]
  const done = { familyId:'A', taskId:task.taskId, expectedVersion:0, done:true, operationId:'done' }
  await a.call('task.setDone',done)
  await expect(b.bus.call('checklist.claim',input)).rejects.toThrow('FORBIDDEN')
  await expect(b.bus.call('class.open',{ classRef:'wrong' })).rejects.toThrow('LINK_UNAVAILABLE')
  await expect(rows(b.bus,'A')).rejects.toThrow('FORBIDDEN')
  await expect(b.bus.call('source.read',{ familyId:'B', sourceId:source.sourceId })).rejects.toThrow('FORBIDDEN')
  await expect(b.bus.call('task.create',{ familyId:'B', copyId:copy.copyId, operationId:'x', localItemId:'x', title:'家庭' })).rejects.toThrow('FORBIDDEN')
  await expect(b.bus.call('task.setDone',{ ...done, familyId:'B' })).rejects.toThrow('FORBIDDEN')
  await b.bus.call('checklist.claim',{ ...input, familyId:'B' })
  expect((await rows(b.bus,'B'))[0].done).toBe(false)
  expect((await rows(a,'A'))[0].done).toBe(true)
  expect(JSON.stringify(await b.bus.call('class.open',{ classRef }))).not.toMatch(/装书包|owner|familyId|taskId|done|member/)
})

test('首次创建丢响应，重启后同家另一成员重领保留原分工、时间和家庭新增行', async () => {
  const { a, b, other, store, publish, firstAssignment } = await setup()
  const classRef = await publish(1)
  const familyId = 'B'
  const input = { familyId, classRef, operationId:'first' }
  b.runtime.nextWrite = 'loseReply'
  await expect(b.bus.call('checklist.claim',input)).rejects.toThrow('CHECK_STATUS')
  const [task] = await rows(b.bus,familyId)
  const homeSchedule = { precision:'period' as const,date:'2026-12-29',period:'晚上' }
  const edit = await b.bus.call('task.edit',{ familyId,taskId:task.taskId,homeSchedule,operationId:'time',expectedVersion:1 })
  await b.bus.call('assignment.choose',{ familyId,taskId:task.taskId,caregiverId:'B-dad',intent:'firstChoice',
    operationId:'assign',expectedVersion:edit.task.version })
  await b.bus.call('task.create',{ familyId,copyId:task.copyId,title:'本家新增',localItemId:'local',operationId:'local' })
  const restart = createSchedule(other.runtime,[],undefined,undefined,new Store(structuredClone(store.data)))
  expect(await restart.call('checklist.claim',input)).toMatchObject({ alreadyClaimed:true,copyId:task.copyId })
  const after = await rows(restart,familyId)
  expect(after).toHaveLength(2)
  expect(after[0]).toMatchObject({ caregiverLabel:'爸爸', homeSchedule })
  expect(firstAssignment).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(await a.call('class.open',{ classRef }))).not.toMatch(/本家新增|爸爸|晚上/)
})
test('不同版本同时首次领取，只固定首个成功版本', async () => {
  const { a, b, other, store, publish,source } = await setup()
  const v1 = await publish(1)
  await a.call('source.save',{ ...source, familyId:'A', operationId:'revise',
    reviewedItems:[{ ...source.reviewedItems[0],time:'09:30' }] })
  const v2 = await publish(2)
  const input = { familyId:'B',operationId:'claim' }
  await Promise.all([other.bus.call('checklist.claim',{ ...input,classRef:v2 }),b.bus.call('checklist.claim',{ ...input,classRef:v1 })])
  expect(store.data.copies).toHaveLength(1)
  expect((await rows(b.bus,'B'))[0].sourceFacts?.time).toBe('09:30')
})
