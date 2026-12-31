import { test, expect } from 'vitest'
import { forget, pause, accepts } from '../../packages/family-agent/src/forget'
import { temporary } from '../../packages/family-agent/src/temporary'
import { controls } from '../../packages/family-agent/src/controls'
import { observe } from '../../packages/family-agent/src/observations'
import { clock } from '../../packages/family-agent/src/fixtures'
const scope = {
  familyId: 'A',
  childId: 'c',
  taskKind: 'pickup',
  dayKind: 'weekday',
  timeBand: 'afternoon'
} as const
const event = {
  familyId: 'A',
  taskId: '1',
  epoch: 1,
  scopeEpoch: 1,
  assignmentVersion: 1,
  scope,
  observedAt: clock.now,
  source: 'confirm' as const,
  caregiverId: 'grandma'
}
test('范围和全家遗忘有清理上限，旧代次不能回写，暂停仍保留规则', () => {
  const initial = { ...controls('A'), autoEnabled: true, scopes: {}, retired: [] }
  const one = forget(initial, { kind: 'scope', scope }, clock.now)
  expect(one.job.cutoffEpoch).toBe(1)
  expect(accepts(one.next, event)).toBe(false)
  expect(accepts(one.next, { ...event, scopeEpoch: 2 })).toBe(true)
  const all = forget(one.next, { kind: 'family' }, clock.now)
  expect(all.next.autoEnabled).toBe(false)
  expect(accepts(all.next, event)).toBe(false)
  expect(pause(initial, true)).toMatchObject({ learningPaused: true, autoEnabled: true })
  expect(accepts(forget(initial, { kind: 'caregiver', id: 'grandma' }, clock.now).next, event)).toBe(false)
})
test('临时代接完成只移除原任务观察，未采纳、退出和替人打卡不改人选', () => {
  const rows = observe(observe([], event), { ...event, taskId: '2' })
  for (const kind of ['ignored', 'withdrawn', 'checkin'] as const)
    expect(temporary(rows, { ...event, kind })).toEqual(rows)
  expect(temporary(rows, { ...event, kind: 'completed' }).map((r) => r.taskId)).toEqual(['2'])
})
