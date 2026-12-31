import { expect, test } from 'vitest'
import { outing } from './fixtures'
import { responseLabel, activityLabel } from '../../apps/miniprogram/src/services/activity/share'
import { choices } from '../../apps/miniprogram/src/services/chat/invitation'
test('保存后定位组织任务、说明不清零，旧安排与取消没有错误按钮', async () => {
  const { activate, a, b, task, familyId } = await outing()
  const rows = await choices(a, familyId, task.copyId!)
  expect(rows.map((t) => t.taskId)).toEqual([task.taskId])
  const { ref, activityId } = await activate()
  const r = await b.call('activity.reply', {
    ref,
    operationId: 'yes',
    alias: '小满',
    adults: 1,
    children: 1,
    choice: 'yes',
    arrangementRevision: 1,
    expectedResponseVersion: 0
  })
  expect(responseLabel(r)).toContain('1 大 1 小')
  const base = { familyId, activityId, expectedVersion: 1 }
  const preview = await a.call('activity.changePreview', {
    ...base,
    intent: 'change',
    publicFields: { ...r.detail, time: '11:00' }
  })
  await a.call('activity.confirmChange', { ...base, reviewRef: preview.reviewRef, operationId: 'edit' })
  expect(responseLabel(await b.call('activity.open', { ref }))).toContain('待重新确认')
  expect(activityLabel('closed')).toBe('报名已结束')
  expect(activityLabel('cancelled')).toBe('活动已取消')
})
