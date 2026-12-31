import { expect, test } from 'vitest'
import { claimNotice, feedback } from '../../apps/miniprogram/src/services/activity/client'
test('新版告知称呼、旧卡和已领取不补授权', () => {
  expect(claimNotice).toContain('发布人会看到')
  expect(feedback({ state: 'new', feedbackMode: 'legacy' }, '小雨')).toEqual({})
  expect(feedback({ state: 'new', feedbackMode: 'first', disclosureVersion: 1 }, ' 小雨 ')).toEqual({
    alias: '小雨',
    disclosureVersion: 1
  })
  expect(feedback({ state: 'current', feedbackMode: 'first', disclosureVersion: 1 }, '小雨')).toEqual({})
})

test('同一来源不必先自用；模拟领取完成后仅原发布人可见反馈', async () => {
  const { Runtime } = await import('../../apps/miniprogram/src/services/mock/runtime')
  const { createSchedule } = await import('../../apps/miniprogram/src/services/mock/schedule')
  const { prepareList } = await import('../../apps/miniprogram/src/services/chat/list')
  const { createCard, editRow } = await import('../../apps/miniprogram/src/services/chat/card')
  const runtime = new Runtime(),
    bus = createSchedule(runtime, [])
  const session = runtime.session()
  const c = editRow(
    { ...createCard('new'), kind: 'list', title: '春游' },
    {
      scope: 'public',
      itemId: 'spring',
      kind: 'meeting',
      date: '2027-01-02',
      time: '08:00',
      place: '学校东门',
      title: '集合'
    }
  )
  const saved = await prepareList(bus, session, c, () => true, 'chat_test')
  expect(saved.bindings.copyId).toBeUndefined()
  const preview = await bus.call('class.preview', {
    familyId: 'A',
    sourceId: saved.bindings.sourceId!,
    operationId: 'p',
    expectedVersion: 1,
    disclosureVersion: 1
  })
  const { classRef, publicationId } = await bus.call('class.activate', {
    familyId: 'A',
    previewRef: preview.previewRef,
    operationId: 'a',
    expectedVersion: 1
  })
  runtime.actor = 'mock-b'
  expect(await bus.call('class.claimInfo', { classRef, familyId: 'B' })).toMatchObject({
    state: 'new',
    feedbackMode: 'first'
  })
  await expect(bus.call('checklist.claim', { familyId: 'B', classRef, operationId: 'old' })).rejects.toThrow()
  await bus.call('checklist.claim', {
    familyId: 'B',
    classRef,
    alias: '小雨',
    operationId: 'n',
    disclosureVersion: 1
  })
  await expect(bus.call('class.claims', { familyId: 'B', publicationId: publicationId! })).rejects.toThrow()
  runtime.actor = 'mock-owner'
  expect((await bus.call('class.claims', { familyId: 'A', publicationId: publicationId! })).rows).toEqual([
    { ordinal: 1, alias: '小雨', state: 'claimed' }
  ])
})
test('模拟版首领后核对更正，更新不改变首领归属', async () => {
  const { Runtime } = await import('../../apps/miniprogram/src/services/mock/runtime')
  const { createSchedule } = await import('../../apps/miniprogram/src/services/mock/schedule')
  const runtime = new Runtime(),
    bus = createSchedule(runtime, [])
  const source = await bus.call('source.save', {
    familyId: 'A',
    title: '春游',
    reviewedItems: [
      {
        scope: 'public',
        itemId: 'row',
        title: '集合',
        kind: 'meeting',
        date: '2027-01-02',
        time: '08:00',
        place: '东门'
      }
    ],
    revision: 0,
    operationId: 'save'
  })
  const publish = async (expectedVersion: number) => {
    const { previewRef } = await bus.call('class.preview', {
      familyId: 'A',
      sourceId: source.sourceId,
      operationId: 'p' + expectedVersion,
      expectedVersion,
      disclosureVersion: 1
    })
    return bus.call('class.activate', {
      familyId: 'A',
      previewRef,
      operationId: 'a' + expectedVersion,
      expectedVersion
    })
  }
  const old = await publish(1)
  runtime.actor = 'mock-b'
  const { copyId } = await bus.call('checklist.claim', {
    familyId: 'B',
    classRef: old.classRef,
    operationId: 'claim',
    disclosureVersion: 1
  })
  runtime.actor = 'mock-owner'
  await bus.call('source.save', {
    ...source,
    familyId: 'A',
    operationId: 'edit',
    reviewedItems: source.reviewedItems.map((r) => ({ ...r, time: '07:50' }))
  })
  const latest = await publish(2)
  runtime.actor = 'mock-b'
  const p = await bus.call('preparation.changePreview', { familyId: 'B', classRef: latest.classRef, copyId })
  expect(p.changes[0].after?.time).toBe('07:50')
  await bus.call('preparation.confirmChange', {
    familyId: 'B',
    copyId,
    reviewRef: p.reviewRef,
    operationId: 'update',
    expectedVersion: p.copyVersion,
    decisions: [{ key: p.changes[0].key, choice: 'apply' }]
  })
  expect((await bus.call('class.claimInfo', { classRef: old.classRef, familyId: 'B' })).state).toBe('older')
})
test('模拟分批中断、换人和恢复保留首次告知，未完成无反馈', async () => {
  const { Runtime } = await import('../../apps/miniprogram/src/services/mock/runtime')
  const { createSchedule } = await import('../../apps/miniprogram/src/services/mock/schedule')
  const rt = new Runtime(),
    bus = createSchedule(rt, [])
  const source = await bus.call('source.save', {
    familyId: 'A',
    title: '春游',
    operationId: 's',
    revision: 0,
    reviewedItems: Array.from({ length: 6 }, (_, i) => ({
      title: '回执' + i,
      scope: 'public' as const,
      kind: 'deadline' as const,
      itemId: 'i' + i,
      time: '09:00',
      date: '2027-01-0' + (i + 1)
    }))
  })
  const p = await bus.call('class.preview', {
    familyId: 'A',
    sourceId: source.sourceId,
    expectedVersion: 1,
    operationId: 'preview',
    disclosureVersion: 1
  })
  const { classRef, publicationId } = await bus.call('class.activate', {
    familyId: 'A',
    previewRef: p.previewRef,
    operationId: 'a',
    expectedVersion: 1
  })
  const x = { familyId: 'B', classRef },
    claim = { ...x, operationId: 'o', disclosureVersion: 1 as const, alias: '橘子' }
  rt.actor = 'mock-b'
  rt.nextWrite = 'loseReply'
  await expect(bus.call('checklist.claim', claim)).rejects.toThrow('CHECK_STATUS')
  expect(await bus.call('class.claimInfo', x)).toMatchObject({
    state: 'creating',
    canResume: true,
    resume: { operationId: 'o', alias: '橘子' }
  })
  rt.actor = 'mock-b-member'
  expect((await bus.call('class.claimInfo', x)).resume).toBeUndefined()
  await expect(bus.call('checklist.claim', claim)).rejects.toThrow('REVIEW_REQUIRED')
  rt.actor = 'mock-owner'
  expect((await bus.call('class.claims', { familyId: 'A', publicationId: publicationId! })).total).toBe(0)
  rt.actor = 'mock-b'
  expect((await bus.call('checklist.claim', claim)).state).toBe('ready')
  rt.actor = 'mock-owner'
  expect((await bus.call('class.claims', { familyId: 'A', publicationId: publicationId! })).total).toBe(1)
})
