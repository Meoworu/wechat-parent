import { expect, test } from 'vitest'
import { fixture } from '../activity-invitation/fixtures'
import { page } from '../../cloudfunctions/family/activity/receipt'
test('分页游标绑定身份范围及版本，不能跨名单或跨变更', () => {
  const rows = Array.from({ length: 41 }, (_, i) => i)
  const { nextCursor } = page(rows, 'scope-a-v1')
  expect(page(rows, 'scope-a-v1', nextCursor).rows[0]).toBe(20)
  expect(() => page(rows, 'scope-b-v1', nextCursor)).toThrow()
  expect(() => page(rows, 'scope-a-v2', nextCursor)).toThrow()
})
test('取消与激活竞争、同号换参和已过回执重发只产生一版', async () => {
  const f = await fixture()
  const p = await f.preview()
  const [a, b] = await Promise.allSettled([
    f.a.call('class.activate', p),
    f.a.call('class.cancel', { ...p, operationId: 'cancel' })
  ])
  expect([a, b].filter((x) => x.status === 'fulfilled')).toHaveLength(1)
  await expect(f.a.call('class.activate', { ...p, expectedVersion: 2 })).rejects.toThrow(
    'IDEMPOTENCY_CONFLICT'
  )
  f.advance(86400001)
  expect(await f.a.call('class.activate', p)).toEqual(a.status === 'fulfilled' ? a.value : null)
  expect(f.docs().filter((r) => r.kind === 'publication')).toHaveLength(1)
})
test('过期预览与两类核对回执失败重扫，不影响活动和响应历史', async () => {
  const { outing } = await import('../activity-invitation/fixtures')
  const { sweepActivities } = await import('../../cloudfunctions/maintenance/retire')
  const f = await outing()
  const { activityId, ref } = await f.activate()
  await f.a.call('activity.changePreview', {
    activityId,
    expectedVersion: 1,
    familyId: f.familyId,
    intent: 'cancel'
  })
  await f.b.call('activity.reply', {
    ref,
    alias: '小雨',
    choice: 'no',
    expectedResponseVersion: 0,
    arrangementRevision: 1,
    operationId: 'r'
  })
  f.advance(86400001)
  f.rollback()
  await expect(sweepActivities(f.db, f.now())).rejects.toThrow()
  await sweepActivities(f.db, f.now())
  expect(
    f.docs().filter((d) => ['actReview', 'actPreview', 'actPending', 'actReceipt'].includes(d.kind))
  ).toHaveLength(0)
  expect((await f.a.call('activity.summary', { activityId })).counts.declined).toBe(1)
})
test('索引分页通过唯一键继续，读取期间清理前页记录不能漏掉下一页', async () => {
  const { database } = await import('../../cloudfunctions/family/core/sdk')
  let entries = Array.from({ length: 206 }, (_, n) => ({ _id: 'k' + String(n).padStart(3, '0'), n }))
  let after = '',
    offset = 0
  const query = {
    command: { gt: (s: string) => s },
    collection: () => query,
    where: (f: { _id?: string }) => {
      after = f._id ?? ''
      return query
    },
    orderBy: () => query,
    skip: (n: number) => {
      offset = n
      return query
    },
    limit: () => query,
    async get() {
      const data = entries.filter((x) => x._id > after).slice(offset, offset + 100)
      entries.shift()
      return { data }
    }
  }
  const db = database({ database: () => query })
  const rows = await db.query<{ n: number }>({ kind: 'actReview' })
  expect(rows.map((r) => r.n)).toEqual(Array.from({ length: 206 }, (_, i) => i))
})
test('活动与家庭双锁顺序覆盖加入、日程、交接与成员资格检查', async () => {
  const { outing } = await import('../activity-invitation/fixtures')
  const f = await outing(),
    { ref } = await f.activate()
  const familyId = f.guest.familyId
  await f.b.call('activity.reply', {
    ref,
    alias: '小雨',
    choice: 'yes',
    adults: 1,
    children: 0,
    expectedResponseVersion: 0,
    arrangementRevision: 1,
    operationId: 'r'
  })
  f.locks.length = 0
  const { taskId } = await f.b.call('activity.join', {
    ref,
    operationId: 'mine',
    arrangementRevision: 1,
    expectedResponseVersion: 1,
    targetKind: 'family',
    familyId,
    intent: 'join',
    expectedTargetVersion: 0,
    expectedLinkVersion: 0,
    version: 1
  })
  expect(f.locks.slice(0, 2)).toEqual(['activity', 'home'])
  f.locks.length = 0
  await f.b.call('task.setDone', {
    taskId: taskId!,
    familyId,
    operationId: 'done',
    expectedVersion: 0,
    done: false
  })
  expect(f.locks.slice(0, 2)).toEqual(['activity', 'home'])
  f.locks.length = 0
  await f.b.call('help.prepare', {
    taskId: taskId!,
    familyId,
    expectedVersion: 1,
    instruction: '请在北门等',
    operationId: 'hp'
  })
  expect(f.locks.slice(0, 2)).toEqual(['activity', 'home'])
})
