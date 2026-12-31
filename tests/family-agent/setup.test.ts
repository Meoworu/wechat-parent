import { test, expect } from 'vitest'
import { fixtures, clock } from '../../packages/family-agent/src/fixtures'

test('固定 16 组独立输入与上海日历', () => {
  expect(new Set(fixtures.map((x) => x.id)).size).toBe(16)
  expect(fixtures[0].input).toMatchObject({ family: 'family-a', confirmed: [], epoch: 1, mode: 'suggest' })
  expect(clock).toEqual({ timezone: 'Asia/Shanghai', now: Date.parse('2026-12-29T09:00:00+08:00') })
})
