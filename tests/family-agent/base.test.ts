import { test, expect, vi } from 'vitest'
import { scopeFor, interval } from '../../packages/family-agent/src/scope'
import { controls, changeControls } from '../../packages/family-agent/src/controls'
import { digest, status, withReceipt } from '../../cloudfunctions/family/agent/receipts'
import type { Receipt } from '../../cloudfunctions/family/core/transaction'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'
import { agentInputs, safeParse } from '../../packages/contracts/src'

test('上海时区、接送、周末、区间与模糊时间分开', () => {
  const at = Date.parse('2026-12-30T02:00:00Z')
  const row = { familyId: 'A', taskKind: 'pickup' as const, scheduledAt: at }
  expect(scopeFor(row, ['a', 'b'])).toBeUndefined()
  expect(scopeFor({ ...row, scheduledAt: undefined }, ['a'])).toBeUndefined()
  expect(scopeFor(row, ['a'])).toMatchObject({ childId: 'a', dayKind: 'weekday', timeBand: 'day' })
  expect(scopeFor({ ...row, taskKind: 'dropoff', scheduledAt: at - 1 }, ['a'])).toMatchObject({
    taskKind: 'dropoff',
    timeBand: 'morning'
  })
  expect(scopeFor({ ...row, scheduledAt: at + 3 * 86400000 }, ['a'])).toMatchObject({ dayKind: 'weekend' })
  expect(interval(at)).toEqual([at - 900000, at + 900000])
  expect(interval(at, at + 1)).toEqual([at, at + 1])
  expect(
    safeParse(agentInputs['assignment.preview'], { familyId: 'A', taskId: 'a', confirmedCount: 3 }).success
  ).toBe(false)
})
test('开关按家隔离，旧版本不能写', async () => {
  const a = controls('A'),
    b = controls('B'),
    advanceAgent = vi.fn()
  const next = await changeControls({ advanceAgent }, a, 0, { autoEnabled: true })
  expect(next).toMatchObject({ autoEnabled: true, revision: 1 })
  expect(b.autoEnabled).toBe(false)
  await expect(changeControls({ advanceAgent }, next, 0, { autoEnabled: false })).rejects.toThrow('STALE_VERSION')
  expect(advanceAgent).toHaveBeenCalledExactlyOnceWith('A')
})
test('同号查询先查权，摘要规范化，过期按业务键去重', async () => {
  let receipt: Receipt | undefined,
    count = 0
  const tx = {
    authorize: vi.fn(),
    receipt: async () => receipt,
    save: async (r: Receipt) => {
      receipt = r
    },
    advanceAgent: vi.fn(),
    advanceView: vi.fn(),
    assignmentChanged: vi.fn()
  }
  const key = {
    familyId: 'A',
    actorId: 'a',
    operationId: 'b',
    command: 'task.create',
    targetId: 't',
    payloadDigest: digest({ a: 1, b: 2 })
  }
  expect(key.payloadDigest).toEqual(digest({ b: 2, a: 1 }))
  const repo = { transaction: <R>(work: (t: typeof tx) => Promise<R>) => work(tx) }
  const handler = {
    exists: async () => count > 0,
    version: async () => count,
    mutate: async () => {
      count++
      return { changed: true, assignment: true }
    },
    project: async () => count
  }
  await withReceipt(repo, key, handler)
  expect(await status(tx, key)).toBe('OK')
  expect(await withReceipt(repo, { ...key, payloadDigest: 'different' }, handler)).toEqual({
    ok: false,
    code: 'IDEMPOTENCY_CONFLICT'
  })
  receipt!.expiresAt = new Date(0).toISOString()
  expect(await withReceipt(repo, key, handler)).toEqual({ ok: true, data: 1 })
  expect(tx.authorize).toHaveBeenCalledTimes(4)
})
test('模拟预览只读且隔离，不能猜测家人', async () => {
  const bus = createSchedule(new Runtime())
  const draft = {
    title: '接大宝放学',
    homeSchedule: { date: '2026-12-30', precision: 'minute' as const, time: '16:30' }
  }
  expect(await bus.call('assignment.preview', { familyId: 'A', draft })).toMatchObject({
    decision: 'none',
    persisted: false
  })
  await expect(bus.call('assignment.preview', { familyId: 'B', draft })).rejects.toThrow('FORBIDDEN')
})
