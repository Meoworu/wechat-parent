import { test, expect } from 'vitest'
import { handoffScene, identities } from '../../apps/miniprogram/src/services/mock/handoff'
import { member, allowed, active } from '../../cloudfunctions/family/handoff/guards'
import { linked, setDone } from '../../cloudfunctions/family/handoff/task-link'

test('同一任务核对家庭、内容、分工和当前指针。打卡只提交一次', () => {
  const t = handoffScene().tasks[0]
  const pointer = { familyId: 'D', taskId: t.taskId, requestId: 'r', detailsVersion: 1, assignmentVersion: 1 }
  t.handoffId = 'r'
  expect(linked(t, pointer)).toBe(true)
  for (const patch of [
    { detailsVersion: 2 },
    { assignmentVersion: 2 },
    { familyId: 'B' },
    { requestId: 'old' }
  ])
    expect(linked(t, { ...pointer, ...patch })).toBe(false)
  const done = setDone(t, true, 0, t.updatedAt)
  expect(setDone(done, true, 0, t.updatedAt)).toBe(done)
  expect(done.doneVersion).toBe(1)
})
test('固定身份、成员代次和截止边界', () => {
  const db = handoffScene()
  const list = db.memberships!
  const m = member(list, 'D', identities.mom, 1)
  expect(allowed(m, { creatorMemberId: identities.mom, creatorGeneration: 1 }, false)).toBe(true)
  expect(allowed(m, { creatorMemberId: identities.mom, creatorGeneration: 1 }, true)).toBe(false)
  for (const a of [identities.u, identities.v, 'unknown'])
    expect(() => member(list, 'D', a)).toThrow('FORBIDDEN')
  expect(() => member(list, 'D', identities.dad, 2)).toThrow('FORBIDDEN')
  expect(active(1, 2)).toBe(true)
  expect(active(2, 2)).toBe(false)
})
