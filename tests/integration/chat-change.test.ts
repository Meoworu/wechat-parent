import { expect, test } from 'vitest'
import { fixture } from '../activity-invitation/fixtures'
test('仅我家更正先预览再确认，不改来源、旧快照或领取反馈', async () => {
  const { a, familyId, source, publish } = await fixture()
  const { classRef } = await publish()
  const x = { familyId, sourceId: source.sourceId, expectedVersion: 1, operationId: 'me' }
  await a.call('checklist.claim', x)
  const { copyId } = await a.call('checklist.claim', x)
  const p = await a.call('preparation.changePreview', {
    familyId,
    copyId,
    patches: [{ itemId: 'meeting', field: 'time', after: '07:50' }]
  })
  expect(p.changes[0].after?.time).toBe('07:50')
  await a.call('preparation.confirmChange', {
    familyId,
    copyId,
    expectedVersion: p.copyVersion,
    reviewRef: p.reviewRef,
    operationId: 'confirm',
    decisions: p.changes.map((d) => ({ key: d.key, choice: 'apply' }))
  })
  expect((await a.call('class.open', { classRef })).list.items[0].time).toBe('08:00')
  expect((await a.call('source.read', { familyId, sourceId: source.sourceId })).revision).toBe(1)
})
test('同一来源稳定行更正重发，先核对本家分支，原始卡不变', async () => {
  const { correctList, patchesFor } = await import('../../apps/miniprogram/src/services/chat/change')
  const { a, familyId, author, source, publish } = await fixture()
  const { classRef } = await publish()
  const c = {
    proposal: {
      changes: [{ itemId: 'meeting', field: 'time', before: '08:00', after: '07:50' }],
      expectedVersion: 1,
      scope: 'home'
    },
    bindings: { sourceId: source.sourceId, revision: 1 }
  } as import('../../apps/miniprogram/src/services/chat/card').ChatCard
  expect(patchesFor(c)).toEqual([{ itemId: 'meeting', field: 'time', after: '07:50' }])
  const revised = await correctList(a, author, c, () => true, 'correct')
  expect(revised.reviewedItems[0]).toMatchObject({ itemId: 'meeting', time: '07:50' })
  expect(revised.sourceId).toBe(source.sourceId)
  expect((await a.call('class.open', { classRef })).list.items[0].time).toBe('08:00')
})
test('选择保留时卡片不回显未采用的改动，已保存的公开旧版仍可重发', async () => {
  const { applyReviewed } = await import('../../apps/miniprogram/src/services/chat/change')
  const f = await fixture()
  const first = await f.publish()
  await f.a.call('source.save', { ...f.source, familyId: f.familyId, operationId: 'edit', title: '新版' })
  const page = await f.a.call('class.publications', { familyId: f.familyId })
  expect(page.rows[0].classRef).toEqual(first.classRef)
  expect(
    applyReviewed(
      [{ itemId: 'a', title: '集合', time: '08:00' }],
      [
        {
          key: 'group_a',
          before: { kind: 'meeting', title: '集合' },
          after: { kind: 'meeting', title: '集合', time: '07:50' }
        }
      ],
      ['group_a']
    )[0].time
  ).toEqual('08:00')
})
test('改期提案按本人、活动和原版本交接，过期、其他账号与其他活动读不到，不能悄悄更新家庭行', async () => {
  const { suggest, proposed } = await import('../../apps/miniprogram/src/services/chat/management')
  const { outing } = await import('../activity-invitation/fixtures')
  const f = await outing(),
    a = await f.activate()
  const changes = [{ itemId: 'mountain', field: 'time', before: '09:00', after: '10:00' }]
  const id = suggest(f.author, a, changes)
  expect(proposed(f.guest, a, id)).toBeUndefined()
  expect(proposed(f.author, { ...a, version: 2 }, id)).toBeUndefined()
  expect(proposed(f.author, a, id)).toEqual({ time: '10:00' })
  expect((await f.b.call('activity.open', { ref: a.ref })).detail.time).toBe('09:00')
})
test('仅我家新增物品在卡片原地可见且能再次删除', async () => {
  const { applyReviewed } = await import('../../apps/miniprogram/src/services/chat/change')
  const after = { kind: 'item' as const, title: '雨衣' }
  const result = applyReviewed([{ itemId: 'a', title: '集合' }], [{ key: 'check_b', after }], [])
  expect(result[1]).toMatchObject({ itemId: 'b', scope: 'home', title: '雨衣' })
  expect(applyReviewed(result, [{ key: 'check_b', before: after }], [])).toHaveLength(1)
})
test('本家两端确认同一改动，保持手改标题，撤销家庭权限后旧票和回执都不可用', async () => {
  const f = await fixture(),
    { a, b, source, familyId } = f
  const { caregiverId } = (await a.call('family.roster', { familyId })).caregivers[0]
  const { inviteRef } = await a.call('invite.create', {
    familyId,
    caregiverId,
    expectedVersion: 1,
    operationId: 'inv'
  })
  await b.call('invite.join', { inviteRef, operationId: 'accept', expectedVersion: 1 })
  await b.call('family.select', { familyId, operationId: 'select' })
  const x = { familyId, sourceId: source.sourceId, operationId: 'me', expectedVersion: 1 }
  await a.call('checklist.claim', x)
  const { copyId } = await a.call('checklist.claim', x)
  const read = async () =>
    ((await a.call('schedule.list', { familyId })) as import('../../packages/contracts/src').Schedule).groups
      .flatMap((g) => g.tasks)
      .find((t) => t.sourceFacts?.kind === 'meeting')!
  const t = await read()
  await a.call('task.edit', {
    familyId,
    taskId: t.taskId,
    operationId: 'own',
    title: '自己改的标题',
    expectedVersion: t.version
  })
  const preview = () =>
    b.call('preparation.changePreview', {
      familyId,
      copyId,
      patches: [{ itemId: 'meeting', field: 'time', after: '07:50' }]
    })
  const p = await preview(),
    q = await preview()
  const save = (r: typeof p, operationId: string) =>
    b.call('preparation.confirmChange', {
      familyId,
      copyId,
      operationId,
      expectedVersion: r.copyVersion,
      reviewRef: r.reviewRef,
      decisions: r.changes.map((d) => ({ key: d.key, choice: 'apply' }))
    })
  const result = await Promise.allSettled([save(p, 'one'), save(q, 'two')])
  expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect((await read()).title).toBe('自己改的标题')
  const m = (await a.call('family.roster', { familyId })).caregivers[0]
  await a.call('member.remove', { familyId, caregiverId, expectedVersion: m.version, operationId: 'remove' })
  await expect(save(p, 'one')).rejects.toThrow('FORBIDDEN')
  await expect(save(q, 'two')).rejects.toThrow('FORBIDDEN')
})
