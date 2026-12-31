import { test, expect } from 'vitest'
import { followGaps, eligible } from '../../packages/family-agent/src/changes'
import type { Task, Suggestion } from '../../packages/contracts/src'
test('不恢复删除和忽略，保护手改、完成、交接，原行标注缺口', () => {
  const t = { taskId: 't', assignmentState: 'proposed', checklist: [] } as unknown as Task
  const rain = {
    action: 'rain',
    actionKey: 'all_rain_departure',
    title: '雨衣',
    phase: 'departure',
    state: 'kept'
  } as Suggestion
  expect(followGaps([t])[0].needs).toContain('confirm')
  expect(eligible(t, rain, [])).toBe(true)
  for (const state of ['edited', 'ignored', 'removed'] as const)
    expect(eligible(t, rain, [{ ...rain, state, actionKey: 'all_rain_before' }])).toBe(false)
  for (const part of [{ handoffId: 'h' }, { done: true }, { stopped: true }])
    expect(eligible({ ...t, ...part }, rain, [])).toBe(false)
  expect(followGaps([{ ...t, done: true }])).toEqual([])
})
