import { test, expect, vi } from 'vitest'
import { outing } from '../activity-invitation/fixtures'
import { query } from '../../apps/miniprogram/src/services/chat/query'
import { Chat } from '../../apps/miniprogram/src/services/chat/turn'
import { Conversation } from '../../apps/miniprogram/src/services/chat/session'
test('四类问题只查授权业务，不重解析，断网无虚构零人数，失权返回不展示', async () => {
  const f = await outing(),
    { a, b, author, guest, task, source } = f
  const { ref, activityId } = await f.activate()
  const scope = author
  const current = () => true
  const model = vi.fn()
  const chat = new Chat(
    new Conversation(scope, () => scope),
    { interpret: model } as never,
    () => f.draft.publicFields.date,
    () => {},
    a
  )
  const q = () => chat.send('有几人参加？')
  expect((await q())?.reply).toContain('0 人')
  await b.call('activity.reply', {
    ref,
    operationId: 'r',
    choice: 'yes',
    alias: '小雨',
    adults: 1,
    children: 2,
    arrangementRevision: 1,
    expectedResponseVersion: 0
  })
  expect((await q())?.reply).toContain('3 人')
  expect(model).not.toHaveBeenCalled()
  const mine = await query(b, guest, 'attendance', '谁来了', undefined, current)
  expect(mine.text).toContain('3 人')
  expect(mine.url).not.toContain('summary')
  expect(mine.text).not.toContain('小雨')
  expect((await query(a, scope, 'schedule', '几点集合', undefined, current)).text).toContain('09:00')
  expect((await query(a, scope, 'help', '谁接手了', { taskId: task.taskId }, current)).text).toContain(
    '未发起'
  )
  await f.publish()
  expect((await query(a, scope, 'claims', '谁领了', { sourceId: source.sourceId }, current)).text).toContain(
    '0 家'
  )
  expect((await query(a, scope, 'attendance', '谁来了', { activityId }, () => false)).url).toBeUndefined()
  expect(
    (
      await query(
        {
          call: async () => {
            throw Error()
          }
        },
        scope,
        'attendance',
        '谁来了',
        undefined,
        current
      )
    ).text
  ).toContain('暂时查不到')
})
test('取消、截止及身份切换后只保留有权历史', async () => {
  const f = await outing(),
    { a, b, author, familyId } = f
  const { activityId } = await f.activate()
  const input = { activityId, familyId, expectedVersion: 1 }
  const { reviewRef } = await a.call('activity.changePreview', { ...input, intent: 'cancel' })
  await a.call('activity.cancel', { ...input, operationId: 'cancel', reviewRef })
  expect((await query(a, author, 'attendance', '谁来了', { activityId }, () => true)).text).toContain(
    '已取消'
  )
  expect((await query(b, author, 'attendance', '谁来了', { activityId }, () => true)).url).toBeUndefined()
})
