import { expect, test, vi } from 'vitest'
import { appId, identity, key } from '../../cloudfunctions/family/core/cloudbase'
import { recognize, status } from '../../cloudfunctions/parse-notice/guard'
import { sweepUsage } from '../../cloudfunctions/maintenance/retire'
import { message, deferred } from '../chat-to-cards/fixtures'
import { setup } from './schedule-fixture'

const x = message('测试隐私'),
  q = { operationId: x.operationId, partId: x.partId, kind: 'text' as const }
const budget = { total: 2, personal: 1 }
test('可信身份、同号并发、预算、只查本人、无正文与旧入口隔离', async () => {
  const { db, now, docs } = setup()
  expect(() => identity({ APPID: appId })).toThrow('FORBIDDEN')
  const late = deferred<string>(),
    call = vi.fn(() => late.promise)
  await expect(recognize(db, 'a', { ...x, actorId: 'b' }, budget, call, now)).rejects.toThrow('INVALID_INPUT')
  await db.run((tx) => tx.insert(key('parse', 'a', x.operationId), { kind: 'parse' }))
  const first = recognize(db, 'a', x, budget, call, now)
  await expect(recognize(db, 'a', x, budget, call, now)).rejects.toThrow('CHECK_STATUS')
  await expect(recognize(db, 'a', { ...x, partId: 'b' }, budget, call, now)).rejects.toThrow(
    'IDEMPOTENCY_CONFLICT'
  )
  expect(await status(db, 'a', q, now)).toBe('running')
  expect(await status(db, 'b', q, now)).toBe('unknown')
  expect(await status(db, 'a', { ...q, partId: 'b' }, now)).toBe('unknown')
  late.resolve('隐私结果')
  await first
  expect(await status(db, 'a', q, now)).toBe('completed')
  await expect(recognize(db, 'a', message('另一段', undefined, '2'), budget, call, now)).rejects.toThrow(
    'MANUAL_AVAILABLE'
  )
  expect(call).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(docs())).not.toContain('隐私')
})
test('两人争最后一份预算，超时不自动补调，到期回收', async () => {
  const { db, now, advance, docs } = setup()
  const call = vi.fn(async () => {
    throw Error('timeout')
  })
  await Promise.allSettled(['a', 'b'].map((id) => recognize(db, id, x, { total: 1, personal: 1 }, call, now)))
  expect(call).toHaveBeenCalledTimes(1)
  expect(await status(db, 'a', q, now)).toBe('unknown')
  expect(docs().filter((x) => x.kind === 'chatUsage' && x.used === 1)).toHaveLength(2)
  advance(86400001)
  await sweepUsage(db, now())
  expect(docs().some((x) => x.kind === 'chatUsage')).toBe(false)
  await expect(
    recognize(db, 'a', message('禁用', undefined, 'off'), { total: 0, personal: 1 }, call, now)
  ).rejects.toThrow('MANUAL_AVAILABLE')
})

test('云适配超时不重发，状态查询不带原文', async () => {
  const { cloudRecognition, request } = await import('../../apps/miniprogram/src/services/chat/adapter')
  const send = vi.fn(async <T>(_: string, action: string, _input: object): Promise<T> =>
    action.endsWith('Status') ? ('unknown' as T) : new Promise<T>(() => {})
  )
  const adapter = cloudRecognition(async <T>(...args: Parameters<typeof send>) => (await send(...args)) as T)
  await expect(request(adapter, x, 5)).rejects.toThrow('CHECK_STATUS')
  expect(await adapter.status(q)).toBe('unknown')
  expect(send.mock.calls).toEqual([
    ['orangeParse', 'chat.interpret', x],
    ['orangeParse', 'chat.recognitionStatus', q]
  ])
})
