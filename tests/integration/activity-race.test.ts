import { expect, test } from 'vitest'
import { outing } from '../activity-invitation/fixtures'
import { key, homeKey, type Home } from '../../cloudfunctions/family/core/cloudbase'
test('同版争抢、丢回包、统计分页串用、报名后旧取消失效、截止冻结和旧核对过期', async () => {
  const f = await outing(),
    { a, b, advance, familyId } = f
  const { ref, activityId } = await f.activate()
  const base = { activityId, familyId, expectedVersion: 1 }
  const cancel = () => a.call('activity.changePreview', { ...base, intent: 'cancel' })
  const first = await cancel()
  const reply = {
    ref,
    alias: '小满',
    adults: 1,
    children: 1,
    choice: 'yes' as const,
    arrangementRevision: 1,
    expectedResponseVersion: 0
  }
  f.loseReply()
  await expect(b.call('activity.reply', { ...reply, operationId: 'm' })).rejects.toThrow('CHECK_STATUS')
  const writes = await Promise.allSettled(
    ['one', 'two'].map((operationId) =>
      b.call('activity.reply', { ...reply, operationId, expectedResponseVersion: 1 })
    )
  )
  expect(writes.filter((w) => w.status === 'fulfilled')).toHaveLength(1)
  await expect(
    a.call('activity.cancel', { ...base, operationId: 'stale', reviewRef: first.reviewRef })
  ).rejects.toThrow('STALE_VERSION')
  for (let i = 0; i < 21; i++)
    await f.client('fresh' + i).call('activity.reply', { ...reply, operationId: 'yes' })
  const s = await a.call('activity.summary', { activityId })
  expect(s.rows).toHaveLength(20)
  const next = { activityId, cursor: s.nextCursor, knownStatsToken: s.statsToken }
  expect((await a.call('activity.summary', next)).rows).toHaveLength(2)
  await expect(a.call('activity.summary', { ...next, group: 'confirmed' })).rejects.toThrow('STALE_VERSION')
  const later = await cancel()
  advance(600001)
  await expect(
    a.call('activity.cancel', { ...base, operationId: 'expired', reviewRef: later.reviewRef })
  ).rejects.toThrow('STALE_VERSION')
  advance(86400000 * 4)
  expect((await b.call('activity.open', { ref })).allowedActions).toEqual([])
  await expect(cancel()).rejects.toThrow()
})
test('组织者失权仅可重核公开事实，删后重入不能写原家庭', async () => {
  const f = await outing(),
    { a, db, familyId, task } = f
  const { activityId } = await f.activate()
  const base = { activityId, expectedVersion: 1 }
  await expect(a.call('activity.changePreview', { ...base, intent: 'cancel' })).rejects.toThrow('FORBIDDEN')
  await db.run(async (tx) => {
    const h = (await tx.get<Home>(homeKey(familyId)))!
    h.members.find((m) => m.actorId === f.author.actorId)!.membershipGeneration++
    await tx.put(homeKey(familyId), h)
  })
  await expect(a.call('activity.status', { familyId, taskId: task.taskId })).rejects.toThrow('FORBIDDEN')
  const p = await a.call('activity.changePreview', { ...base, intent: 'cancel' })
  expect(p.sync).toBe(false)
  expect(
    (await a.call('activity.cancel', { ...base, reviewRef: p.reviewRef, operationId: 'cancel' })).status
  ).toBe('cancelled')
})
