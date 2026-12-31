import { expect, test } from 'vitest'
import { parse, taskKey, taskSchema, taskDate } from '../../packages/contracts/src'

test('独立待办和副本待办去重范围不同，只有来源行可带老师事实', () => {
  const base = { familyId: 'A', taskId: 'a', localItemId: 'a', version: 1, title: ' 水壶 ',
    updatedAt: '2026-12-29T00:00:00Z', done: false, doneVersion: 0, order: 0 }
  const independent = parse(taskSchema, base)
  expect(independent.title).toBe('水壶')
  const sourceFacts = { date: '2026-12-30', kind: 'meeting', time: '07:50' }
  expect(() => parse(taskSchema, { ...base, sourceFacts })).toThrow()
  expect(() => parse(taskSchema, { ...base, sourceItemId: 'i' })).toThrow()
  const copy = parse(taskSchema, { ...base, sourceFacts, sourceItemId: 'i', copyId: 'c' })
  expect(taskKey(copy)).not.toEqual(taskKey(independent))
  expect(taskDate(copy)).toBe('2026-12-30')
  expect(taskDate({ ...copy, homeSchedule: { precision: 'day', date: '2026-12-29' } })).toBe('2026-12-29')
})

import { displayTitle, timeLabels } from '../../apps/miniprogram/src/components/time'
test('准备时间不覆盖老师期限', () => {
  const task = parse(taskSchema, { familyId: 'A', taskId: 'a', localItemId: 'a', version: 1,
    title: '回执', updatedAt: '2026-12-29T00:00:00Z', done: false, doneVersion: 0, order: 0,
    sourceFacts: { date: '2026-12-29', kind: 'deadline', time: '21:00' }, copyId: 'c', sourceItemId: 'i',
    homeSchedule: { date: '2026-12-29', precision: 'period', period: '晚上' } })
  expect(timeLabels(task)).toEqual(['晚上 · 我家安排', '21:00 前'])
})

test('地点自带集合说明时标题和时间行都不再追加集合', () => {
  const task = parse(taskSchema, {
    familyId: 'A', taskId: 'a', localItemId: 'a', version: 1, title: '亲子徒步',
    updatedAt: '2026-12-29T00:00:00Z', done: false, doneVersion: 0, order: 0,
    sourceFacts: { date: '2026-12-30', kind: 'meeting', time: '07:50', place: '公园北门集合' },
    copyId: 'c', sourceItemId: 'i'
  })
  expect(timeLabels(task)).toEqual(['07:50', '公园北门集合'])
  expect(displayTitle({ ...task, title: '集合' })).toBe('到公园北门集合')
})
