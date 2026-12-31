import { expect, test } from 'vitest'
import { outing } from '../activity-invitation/fixtures'
test('多端预览一个安排，发布复用，分享不等于送达或报名', async () => {
  const { a, b, draft, previewAct, activate, docs } = await outing()
  const two = await a.call('activity.preview', { ...draft, operationId: 'second' })
  await expect(b.call('activity.open', { ref: previewAct.previewRef })).rejects.toThrow('LINK_UNAVAILABLE')
  const [first, next] = await Promise.all([activate(), activate('publish2', two)])
  expect(first).toEqual(next)
  const open = await b.call('activity.open', { ref: first.ref })
  expect(open.total).toBe(0)
  expect(open.allowedActions).not.toContain('summary')
  expect(JSON.stringify(open)).not.toMatch(/taskId|actorId|familyId|ownerId|secret/)
  expect(docs().filter((r) => r.kind === 'activity')).toHaveLength(1)
  expect((await a.call('activity.mine', {})).rows).toHaveLength(1)
  expect((await b.call('activity.mine', {})).rows).toHaveLength(0)
})
test('改任务版本、伪造私有字段、超时和过期不可发，发布失联按原任务查证', async () => {
  const { a, b, task, draft, activate, advance, familyId, loseReply } = await outing()
  await expect(
    a.call('activity.preview', { ...draft, publicFields: { ...draft.publicFields, actorId: 'x' } } as never)
  ).rejects.toThrow('INVALID_INPUT')
  await expect(b.call('activity.preview', draft)).rejects.toThrow()
  await a.call('task.edit', {
    familyId,
    taskId: task.taskId,
    title: '变更',
    operationId: 'edit',
    expectedVersion: task.version
  })
  await expect(activate()).rejects.toThrow()
  const f = await outing()
  f.loseReply()
  await expect(f.activate()).rejects.toThrow('CHECK_STATUS')
  expect(
    (await f.a.call('activity.status', { familyId: f.familyId, taskId: f.task.taskId })).activityId
  ).toBeTruthy()
  const other = await outing()
  other.advance(86400001)
  await expect(other.activate()).rejects.toThrow()
})
