import { test, expect } from 'vitest'
import { fixture, cases } from '../activity-invitation/fixtures'
import type { Schedule, ChangePreview } from '../../packages/contracts/src'
async function prepare() {
  const f = await fixture()
  const { a, b, guest, familyId, source } = f
  const first = await f.publish()
  const x = {
    familyId: guest.familyId,
    classRef: first.classRef,
    operationId: 'claim',
    disclosureVersion: 1 as const,
    plans: [{ index: 0, homeSchedule: { precision: 'minute' as const, time: '07:00', date: '2027-01-02' } }]
  }
  await b.call('checklist.claim', x)
  const { copyId } = await b.call('checklist.claim', x)
  const read = async () =>
    ((await b.call('schedule.list', { familyId: guest.familyId })) as Schedule).groups
      .flatMap((g) => g.tasks)
      .find((t) => t.copyId === copyId)!
  const before = await read()
  const reviewedItems = source.reviewedItems.map((r) =>
    r.itemId === 'meeting' ? { ...r, time: cases.checklist.versions.v2 } : r
  )
  await a.call('source.save', { ...source, reviewedItems, familyId, operationId: 'edit' })
  const second = await f.publish('2', false, 2)
  const base = { familyId: guest.familyId, copyId }
  const preview = () => b.call('preparation.changePreview', { ...base, classRef: second.classRef })
  const submit = (p: ChangePreview, operationId = 'update') =>
    b.call('preparation.confirmChange', {
      ...base,
      operationId,
      expectedVersion: p.copyVersion,
      reviewRef: p.reviewRef,
      decisions: p.changes.map((d) => ({ key: d.key, choice: 'apply' as const }))
    })
  return { ...f, first, second, read, preview, before, submit, base }
}
test('旧卡跨家被拒，先看差异，两端同时确认，保留私有时刻和原归属', async () => {
  const { a, b, c, first, second, read, preview, submit, before, base, visitor, familyId } = await prepare()
  const p = await preview(),
    q = await preview()
  expect((await read()).sourceFacts?.time).toBe('08:00')
  expect(p.changes).toHaveLength(1)
  await expect(
    c.call('preparation.changePreview', {
      familyId: visitor.familyId,
      copyId: base.copyId,
      classRef: second.classRef
    })
  ).rejects.toThrow('FORBIDDEN')
  await Promise.all([submit(p), submit(q, 'two')])
  expect(await read()).toMatchObject({
    taskId: before.taskId,
    sourceFacts: { time: '07:50' },
    homeSchedule: { time: '07:00' }
  })
  expect((await b.call('class.claimInfo', { familyId: base.familyId, classRef: first.classRef })).state).toBe(
    'older'
  )
  await expect(b.call('preparation.changePreview', { ...base, classRef: first.classRef })).rejects.toThrow()
  expect((await a.call('class.claims', { familyId, publicationId: first.publicationId! })).total).toBe(1)
  expect((await a.call('class.claims', { familyId, publicationId: second.publicationId! })).total).toBe(0)
})
test('期间勾选与过期令牌阻止静默改写，重看后保留打卡', async () => {
  const { b, preview, submit, base, read, before, advance } = await prepare()
  const p = await preview()
  await b.call('task.check', {
    familyId: base.familyId,
    taskId: before.taskId,
    operationId: 'check',
    expectedVersion: 0,
    itemId: before.checklist![0].itemId,
    done: true
  })
  await expect(submit(p)).rejects.toThrow('STALE_VERSION')
  const q = await preview()
  advance(600001)
  await expect(submit(q)).rejects.toThrow()
  await submit(await preview())
  expect((await read()).checklist![0].done).toBe(true)
})
test('同版原快照能证明时恢复缺失映射，不能根据新版顺序认领', async () => {
  const { db, base, read, preview, submit } = await prepare()
  await db.run(async (tx) => {
    const c = (await tx.get<import('../../cloudfunctions/family/copies/materialize').Copy>(base.copyId))!
    delete c.lines
    await tx.put(base.copyId, c)
  })
  const review = await preview()
  await submit(review)
  expect((await read()).sourceFacts?.time).toBe('07:50')
})
test('更正重核接手状态，确认前旧说明仍有效，确认后旧卡回报和提醒都失效', async () => {
  const f = await prepare(),
    { b, c, base, before, preview, submit, read } = f
  const { familyId } = base
  const target = { familyId, taskId: before.taskId }
  const d = await b.call('help.prepare', {
    ...target,
    expectedVersion: before.version,
    instruction: '北侧集合点',
    operationId: 'prep'
  })
  const { ref } = await b.call('help.activate', {
    previewRef: d.previewRef,
    expectedVersion: d.version,
    operationId: 'active'
  })
  const requestId = (await read()).handoffId!
  await c.call('help.respond', { ref, willing: true, displayAlias: '阿姨', operationId: 'reply' })
  const p = await b.call('help.review', { ...target, requestId }),
    row = p.offers[0]
  await b.call('help.confirm', {
    familyId,
    requestId,
    expectedVersion: p.version,
    detailsVersion: p.detailsVersion,
    matchCode: row.matchCode,
    verified: true,
    responseId: row.responseId,
    responseVersion: row.version,
    operationId: 'confirm'
  })
  const q = await preview()
  expect(q.changes[0].handoff).toBe(true)
  expect(await c.call('help.detail', { ref })).toMatchObject({ instruction: '北侧集合点' })
  await submit(q)
  await expect(c.call('help.detail', { ref })).rejects.toThrow()
  await expect(c.call('help.complete', { ref, operationId: 'late', expectedVersion: 1 })).rejects.toThrow()
  expect((await read()).assignmentState).toBe('replan')
})
test('换代账号不能使用原核对票，过期版本也不能读取原确认结果', async () => {
  const { preview, submit, db, base, guest, read } = await prepare()
  const p = await preview()
  const { homeKey } = await import('../../cloudfunctions/family/core/cloudbase')
  await db.run(async (tx) => {
    const id = homeKey(base.familyId)
    const h = (await tx.get<import('../../cloudfunctions/family/core/cloudbase').Home>(id))!
    h.members.find((m) => m.actorId === guest.actorId)!.membershipGeneration++
    await tx.put(id, h)
  })
  await expect(submit(p)).rejects.toThrow('FORBIDDEN')
  expect((await read()).sourceFacts?.time).toBe('08:00')
})
test('我家改址保留原公开基线，回包丢失只核验本人确认，公开只改时间不会覆盖私改', async () => {
  const f = await prepare(),
    { b, base, preview, submit, read } = f
  const r = await b.call('preparation.changePreview', {
    ...base,
    patches: [{ itemId: 'meeting', field: 'place', after: '我家西门' }]
  })
  f.loseReply()
  await expect(submit(r, 'own')).rejects.toThrow('CHECK_STATUS')
  expect(await b.call('preparation.changeStatus', { ...base, originalOperationId: 'own' })).toEqual({
    recorded: true
  })
  expect(await b.call('preparation.changeStatus', { ...base, originalOperationId: 'claim' })).toEqual({
    recorded: false
  })
  const next = await preview()
  expect(next.changes[0].before?.place).toBe('学校东门')
  expect(next.changes[0].current?.place).toBe('我家西门')
  expect(next.changes[0].conflict).toBe(true)
  await submit(next)
  expect((await read()).sourceFacts).toMatchObject({ place: '我家西门', time: '07:50' })
})
