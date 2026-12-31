import { expect, test } from 'vitest'
import { setup } from './schedule-fixture'
import {
  homeKey,
  service,
  identity,
  appId,
  type Home,
  type Account
} from '../../cloudfunctions/family/core/cloudbase'

async function fixture() {
  const ctx = setup()
  const { a } = ctx
  const session = await a.call('session.open', {}),
    { familyId, membershipGeneration } = session
  const draftRef = 'chat_test_1'
  const source = await a.call('source.save', {
    familyId,
    membershipGeneration,
    draftRef,
    operationId: 's',
    revision: 0,
    title: '私人安排',
    reviewedItems: Array.from({ length: 5 }, (_, i) => ({
      title: '买文具' + i,
      date: '2026-12-30',
      kind: 'item' as const,
      scope: 'home' as const,
      itemId: 'r' + i
    }))
  })
  const sourceId = source.sourceId
  const claim = () =>
    a.call('checklist.claim', { familyId, sourceId, operationId: 'join', expectedVersion: 1 })
  return { ...ctx, session, familyId, draftRef, sourceId, claim }
}
test('作者按两种键恢复，分批仅本人可续，回执过期后按副本和任务核对', async () => {
  const { familyId, draftRef, sourceId, a, claim, advance, docs } = await fixture()
  expect(await a.call('card.resolve', { familyId, draftRef: 'chat_unused' })).toMatchObject({
    state: 'new',
    actions: ['save']
  })
  expect(await a.call('card.resolve', { familyId, draftRef })).toMatchObject({
    sourceId,
    state: 'saved',
    revision: 1,
    actions: ['claim']
  })
  const { copyId } = await claim()
  expect(await a.call('card.resolve', { familyId, sourceId })).toMatchObject({
    copyId,
    state: 'creating',
    canResume: true,
    actions: ['resume']
  })
  const taskId = docs().find((d) => d.kind === 'task').task.taskId
  await expect(a.call('card.resolve', { familyId, taskId })).rejects.toThrow('FORBIDDEN')
  await claim()
  advance(86400001)
  const before = docs()
  expect(await a.call('card.resolve', { familyId, copyId })).toEqual({
    state: 'ready',
    copyId,
    copyVersion: 2,
    actions: ['view'],
    canResume: false
  })
  expect(await a.call('card.resolve', { familyId, taskId })).toMatchObject({
    state: 'ready',
    taskId,
    taskVersion: 1,
    copyId,
    actions: ['view']
  })
  expect(await a.call('card.resolve', { familyId, draftRef })).toMatchObject({
    state: 'ready',
    sourceId,
    copyId,
    revision: 1,
    canResume: false
  })
  expect(docs()).toEqual(before)
})
test('拒绝分享、子项和多个定位，跨家不可见', async () => {
  const { a, b, familyId, sourceId, claim } = await fixture()
  const other = await b.call('session.open', {})
  const { copyId } = await claim()
  for (const data of [
    {},
    { classRef: 'class-ref' },
    { draftRef: 'class-token' },
    { ref: 'token' },
    { sourceId, copyId },
    { activityId: 'a' },
    { requestId: 'r' },
    { copyId, actorId: 'fake' }
  ]) {
    await expect(a.call('card.resolve', { familyId, ...data } as never)).rejects.toThrow('INVALID_INPUT')
  }
  for (const data of [{ sourceId }, { copyId }, { taskId: 'r0' }])
    await expect(b.call('card.resolve', { familyId: other.familyId, ...data })).rejects.toThrow('FORBIDDEN')
})
test('同家成员只能见本家结果，重入旧成员代次失效', async () => {
  const { a, b, db, session, now, familyId, draftRef, sourceId, claim } = await fixture()
  const other = await b.call('session.open', {})
  const { copyId } = await claim()
  await claim()
  await db.run(async (tx) => {
    const h = (await tx.get<Home>(homeKey(familyId)))!
    const account = (await tx.get<Account>(other.actorId))!
    h.members.push({ ...h.members[0], actorId: other.actorId, role: 'member' })
    h.members[0].membershipGeneration++
    await tx.put(homeKey(familyId), h)
    await tx.put(other.actorId, { ...account, familyId, familyIds: [familyId] })
  })
  for (const client of [a, b])
    for (const data of [{ sourceId }, { draftRef }])
      await expect(client.call('card.resolve', { familyId, ...data })).rejects.toThrow('FORBIDDEN')
  const view = await b.call('card.resolve', { familyId, copyId })
  expect(view.actions).toEqual(['view'])
  expect(JSON.stringify(view)).not.toMatch(/sourceId|review|author|draftRef|私人安排/)
  const stale = service(db, identity({ APPID: appId, OPENID: 'a' }), now, undefined, session)
  await expect(stale.call('card.resolve', { familyId, copyId })).rejects.toThrow('FORBIDDEN')
})
test('SC-005 作者可查原卡，参与者、转发者、另一家庭、已删除成员只可读活动与班级公开详情', async () => {
  const { outing } = await import('../activity-invitation/fixtures')
  const f = await outing(),
    { familyId, a, b, c } = f
  const { ref } = await f.activate(),
    { classRef } = await f.publish()
  const sourceId = f.source.sourceId
  const other = f.client('other-family'),
    removed = f.client('removed')
  await openBoth()
  async function openBoth() {
    await Promise.all([other, removed].map((bus) => bus.call('session.open', {})))
  }
  const [person] = (await a.call('family.roster', { familyId })).caregivers
  const { inviteRef } = await a.call('invite.create', {
    familyId,
    caregiverId: person.caregiverId,
    operationId: 'invite',
    expectedVersion: person.version
  })
  await removed.call('invite.join', { inviteRef, expectedVersion: 1, operationId: 'join' })
  const updated = (await a.call('family.roster', { familyId })).caregivers.find(
    (r) => r.caregiverId === person.caregiverId
  )!
  await a.call('member.remove', {
    familyId,
    caregiverId: updated.caregiverId,
    expectedVersion: updated.version,
    operationId: 'remove'
  })
  await b.call('activity.reply', {
    ref,
    choice: 'yes',
    adults: 1,
    children: 0,
    alias: '小满',
    operationId: 'reply',
    expectedResponseVersion: 0,
    arrangementRevision: 1
  })
  const original = await a.call('card.resolve', { familyId, sourceId })
  expect(JSON.stringify(original)).toContain(sourceId)
  for (const bus of [b, c, other, removed]) {
    await expect(bus.call('card.resolve', { familyId, sourceId })).rejects.toThrow('FORBIDDEN')
    expect((await bus.call('activity.open', { ref })).total).toBe(1)
    expect(JSON.stringify(await bus.call('class.open', { classRef }))).not.toContain('妈妈装书包')
    await expect(bus.call('source.read', { familyId, sourceId })).rejects.toThrow('FORBIDDEN')
  }
})
