import { expect, test } from 'vitest'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule, spring } from '../../apps/miniprogram/src/services/mock/schedule'
import { Store } from '../../apps/miniprogram/src/services/mock/store'
import { scenes } from '../../apps/miniprogram/src/services/mock/scenes'

const familyId = 'A'
const edit = { familyId, caregiverId: 'mom', operationId: 'edit', expectedVersion: 1, label: '妈妈' }
const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q=='
function setup() {
  const store = new Store(scenes(spring()))
  const user = new Runtime()
  user.actor = 'mock-b'
  const client = (rt: Runtime) => createSchedule(rt, [], undefined, undefined, store)
  return { store, owner: client(new Runtime()), guest: client(user), user }
}

test('同名称呼按各自编号显示，照片只随家庭视图返回，不写入待办和班级卡', async () => {
  const { owner, store, guest } = setup()
  const update = { ...edit, avatar: photo }
  await owner.call('caregiver.save', update)
  await owner.call('caregiver.save', update)
  const roster = await owner.call('caregiver.save', {
    familyId,
    label: '妈妈',
    expectedVersion: 0,
    avatar: 'aunt',
    operationId: 'second'
  })
  expect(roster.caregivers.at(-1)?.avatar).toBe('aunt')
  await owner.call('child.save', {
    familyId,
    nickname: '大宝',
    childId: 'child-1',
    avatar: 'girl',
    operationId: 'kid',
    expectedVersion: 1
  })
  const view = await owner.call('schedule.list', { familyId })
  if (!('groups' in view)) throw Error()
  const tasks = view.groups.flatMap((g) => g.tasks)
  expect(tasks.find((t) => t.taskId === 'a')).toMatchObject({ caregiverAvatar: photo, childAvatar: 'girl' })
  expect(tasks.find((t) => t.taskId === 'b')?.caregiverAvatar).toBeUndefined()
  expect(
    JSON.stringify([store.data.tasks, store.data.sources, store.data.cards, store.data.agents])
  ).not.toContain(photo)
  expect(JSON.stringify(await guest.call('class.open', { classRef: 'class-spring' }))).not.toContain(photo)
  await expect(guest.call('family.roster', { familyId })).rejects.toThrow('FORBIDDEN')
  const renamed = await owner.call('caregiver.save', {
    ...edit,
    operationId: 'rename',
    expectedVersion: 2,
    label: '家长'
  })
  expect(renamed.caregivers[1].avatar).toBe(photo)
  const reset = await owner.call('caregiver.save', {
    ...edit,
    operationId: 'reset',
    expectedVersion: 3,
    avatar: null
  })
  expect(reset.caregivers[1].avatar).toBeUndefined()
  expect(JSON.stringify(store.data)).not.toContain(photo)
})

test('邀请不会展示已有头像，加入后仅本人可改自己的头像，移除后不再保留', async () => {
  const { owner, guest, store, user } = setup()
  await owner.call('caregiver.save', { ...edit, avatar: 'grandma' })
  const { inviteRef } = await owner.call('invite.create', {
    familyId,
    caregiverId: 'mom',
    expectedVersion: 2,
    operationId: 'invite'
  })
  expect(await guest.call('invite.inspect', { inviteRef })).toEqual({ state: 'pending', version: 1 })
  await guest.call('invite.accept', {
    inviteRef,
    expectedVersion: 1,
    operationId: 'accept',
    displayName: '小橙'
  })
  await guest.call('family.select', { familyId, operationId: 'switch' })
  const change = { familyId, caregiverId: 'mom', avatar: photo, expectedVersion: 3, operationId: 'self' }
  await expect(guest.call('caregiver.avatar', { ...change, caregiverId: 'dad' })).rejects.toThrow('FORBIDDEN')
  await expect(guest.call('caregiver.avatar', { ...change, expectedVersion: 1 })).rejects.toThrow(
    'STALE_VERSION'
  )
  await expect(guest.call('caregiver.save', { ...edit, expectedVersion: 3, avatar: photo })).rejects.toThrow(
    'FORBIDDEN'
  )
  user.nextWrite = 'loseReply'
  await expect(guest.call('caregiver.avatar', change)).rejects.toThrow('CHECK_STATUS')
  expect((await guest.call('caregiver.avatar', change)).caregivers[1]).toMatchObject({
    avatar: photo,
    version: 4,
    label: '妈妈'
  })
  expect((await owner.call('family.roster', { familyId })).caregivers[1].avatar).toBe(photo)
  await owner.call('member.remove', {
    familyId,
    caregiverId: 'mom',
    operationId: 'remove',
    expectedVersion: 4
  })
  await expect(guest.call('caregiver.avatar', change)).rejects.toThrow('FORBIDDEN')
  expect(JSON.stringify(store.data)).not.toContain(photo)
})

test.each([
  'https://example.org/a.jpg',
  'wxfile://tmp/no',
  'data:image/svg+xml;base64,abc',
  'unknown',
  photo.repeat(600)
])('不接受外链、临时路径、任意图像格式或过大数据 %#', async (avatar) => {
  const { owner } = setup()
  await expect(owner.call('caregiver.save', { ...edit, avatar })).rejects.toThrow('INVALID_INPUT')
})

test('常用称呼自动匹配，手选优先，未知称呼和孩子有各自的默认形象', async () => {
  const { portrait, squareCrop } = await import('../../apps/miniprogram/src/services/portrait')
  expect(['爸爸', '妈妈', '爷爷', '奶奶', '外公', '外婆'].map((name) => portrait(name))).toEqual([
    'dad',
    'mom',
    'grandpa',
    'grandma',
    'granddad',
    'granny'
  ])
  expect(portrait('小宝', true)).toBe('baby')
  expect(portrait('大宝', true)).toBe('kid')
  expect(portrait('爸爸', true)).toBe('kid')
  expect(portrait('爸爸', false, 'uncle')).toBe('uncle')
  expect(portrait('小麦')).toBe('friend')
  expect(squareCrop(120, 80)).toEqual([20, 0, 80, 80])
  expect(squareCrop(90, 120)).toEqual([0, 15, 90, 90])
  expect(() => squareCrop(0, 10)).toThrow()
})

test('临时帮手和家人填同一称呼，只在家内核实页显示真实成员的头像', async () => {
  const { scene, respond, review } = await import('../integration/handoff/local')
  const s = scene()
  const ref = await s.share()
  const member = await respond(s.dad, ref)
  const external = await respond(s.u, ref)
  const offers = (await review(s)).offers
  expect(offers.find((r) => r.responseId === member.mine!.responseId)?.avatar).toBe('dad')
  expect(offers.find((r) => r.responseId === external.mine!.responseId)?.avatar).toBeUndefined()
  await s.dad.call('caregiver.avatar', {
    familyId: 'D',
    caregiverId: 'D-dad',
    avatar: photo,
    operationId: 'pic',
    expectedVersion: 1
  })
  expect((await review(s)).offers.find((r) => r.responseId === member.mine!.responseId)?.avatar).toBe(photo)
  expect(JSON.stringify(await s.u.call('help.open', { ref }))).not.toContain(photo)
  expect(JSON.stringify(s.store.data.help)).not.toContain(photo)
})

test('保存失败与同号换图均不会覆盖原头像', async () => {
  const { owner, store } = setup()
  await owner.call('caregiver.save', { ...edit, avatar: 'dad' })
  await expect(owner.call('caregiver.save', { ...edit, avatar: 'grandma' })).rejects.toThrow(
    'IDEMPOTENCY_CONFLICT'
  )
  const rollback = new Store(structuredClone(store.data), () => {
    throw Error('storage')
  })
  const bus = createSchedule(new Runtime(), [], undefined, undefined, rollback)
  await expect(
    bus.call('caregiver.save', { ...edit, operationId: 'rollback', expectedVersion: 2, avatar: photo })
  ).rejects.toThrow('storage')
  expect((await bus.call('family.roster', { familyId })).caregivers[1].avatar).toBe('dad')
})
