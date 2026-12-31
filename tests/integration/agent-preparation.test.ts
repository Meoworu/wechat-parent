import { expect, test, vi } from 'vitest'
import { setup } from './schedule-fixture'
import { runActivities } from '../../cloudfunctions/parse-notice/notice'
const date = '2026-12-30'
const notice = {
  title: '春游',
  items: [
    { title: '集合', kind: 'meeting' as const, place: '学校东门', date, time: '08:00' },
    { title: '穿运动校服', kind: 'item' as const, date },
    { title: '带水壶', kind: 'item' as const, date }
  ]
}
test('一次解析，重复集合只改春游，游泳不串时间', async () => {
  const model = vi.fn(async () => ({
    activities: [
      { lines: [0, 2], notice: { ...notice, items: [...notice.items, notice.items[0]] }, hints: [] },
      {
        lines: [1],
        notice: {
          title: '游泳课',
          items: [{ kind: 'meeting', title: '游泳课', time: '14:00', place: '泳池', date }]
        },
        hints: []
      }
    ]
  }))
  const { activities } = await runActivities(
    {
      text: '周三春游，8点学校东门集合，穿运动校服带水壶。\n周三游泳课14:00泳池集合。',
      correction: '春游集合更正为7:50',
      date,
      photo: false,
      timezone: 'Asia/Shanghai'
    },
    model
  )
  expect(model).toHaveBeenCalledOnce()
  expect(
    activities.map((a) => a.notice.items.filter((i) => i.kind === 'meeting').map((i) => i.time))
  ).toEqual([['07:50'], ['14:00']])
})
test.each([true, false])('私有区与班级快照隔离，重放和并发采纳不改打卡，完成状态 %s', async (done) => {
  const { a, b, docs } = setup(),
    { familyId } = await a.call('session.open', {}),
    other = await b.call('session.open', {})
  const preview = await a.call('preparation.preview', { familyId, notice })
  expect(preview.decisions.length).toBeGreaterThanOrEqual(2)
  const input = {
    familyId,
    operationId: 'save',
    revision: 0,
    title: '春游',
    draftRef: 'card7',
    membershipGeneration: 1,
    reviewedItems: notice.items.map((r, i) => ({ ...r, itemId: 'fact' + i, scope: 'public' as const })),
    preparation: {
      ...preview,
      decisions: preview.decisions.map((d, i) =>
        i === 0
          ? { ...d, title: '私人背包', state: 'edited' as const }
          : i === 1
            ? { ...d, state: 'removed' as const }
            : d
      )
    }
  }
  const s = await a.call('source.save', input)
  await expect(
    a.call('source.save', {
      ...input,
      operationId: 'change',
      draftRef: undefined,
      membershipGeneration: undefined,
      sourceId: s.sourceId,
      revision: 1,
      reviewedItems: [
        ...input.reviewedItems,
        { ...input.reviewedItems[0], itemId: 'prep_' + preview.decisions[0].actionKey }
      ]
    })
  ).rejects.toThrow()
  const { previewRef, list } = await a.call('class.preview', {
    familyId,
    sourceId: s.sourceId,
    expectedVersion: 1,
    operationId: 'preview'
  })
  expect(list.items).toHaveLength(3)
  expect(JSON.stringify(list)).not.toContain('私人')
  expect(docs().filter((r) => r.kind === 'task')).toHaveLength(0)
  const { classRef } = await a.call('class.activate', {
    familyId,
    previewRef,
    operationId: 'activate',
    expectedVersion: 1
  })
  const claim = { familyId, sourceId: s.sourceId, expectedVersion: 1, operationId: 'join' }
  const part = await a.call('checklist.claim', claim)
  expect(part.state).toBe('creating')
  expect(
    (await a.call('source.resolveDraft', { familyId, draftRef: 'card7', membershipGeneration: 1 })).state
  ).toBe('saved')
  await a.call('checklist.claim', claim)
  await a.call('checklist.claim', claim)
  const tasks = () =>
    docs()
      .filter((r) => r.kind === 'task')
      .map((r) => r.task)
  expect(tasks()).toHaveLength(1)
  const kept = tasks()[0].checklist.map((c: { title: string }) => c.title)
  expect(kept.filter((s: string) => s === '私人背包')).toHaveLength(1)
  expect(kept).not.toContain(preview.decisions[1].title)
  const take = { familyId: other.familyId, classRef, operationId: 'take' }
  const { copyId } = await b.call('checklist.claim', take)
  await expect(a.call('preparation.preview', { familyId, copyId })).rejects.toThrow('FORBIDDEN')
  const p = await b.call('preparation.preview', { familyId: other.familyId, copyId })
  expect(JSON.stringify(p)).not.toContain('私人背包')
  const apply = {
    copyId,
    familyId: other.familyId,
    operationId: 'apply',
    expectedVersion: p.version,
    preparation: p
  }
  const result = await Promise.allSettled([
    b.call('preparation.apply', apply),
    b.call('preparation.apply', { ...apply, operationId: 'other' })
  ])
  expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  await b.call('preparation.apply', apply)
  const theirs = () => tasks().filter((t) => t.familyId === other.familyId)
  const [t] = theirs()
  expect(t.checklist.map((c: { title: string }) => c.title)).not.toContain('私人背包')
  await b.call('task.setDone', {
    familyId: other.familyId,
    taskId: t.taskId,
    operationId: 'done',
    expectedVersion: 0,
    done
  })
  await b.call('checklist.claim', take)
  await b.call('preparation.apply', apply)
  expect(theirs()).toHaveLength(1)
  expect(theirs()[0].checklist).toHaveLength(2 + p.decisions.length)
  expect(theirs().find((r) => r.taskId === t.taskId).done).toBe(done)
  const own = tasks().find((row) => row.familyId === familyId)
  const corrected = await a.call('source.save', {
    ...s,
    familyId,
    operationId: 'earlier',
    reviewedItems: s.reviewedItems.map((v) => (v.kind === 'meeting' ? { ...v, time: '07:50' } : v))
  })
  const second = { familyId, expectedVersion: corrected.revision }
  const card = await a.call('class.preview', {
    ...second,
    sourceId: s.sourceId,
    operationId: 'review2',
    disclosureVersion: 1
  })
  const v2 = await a.call('class.activate', {
    ...second,
    previewRef: card.previewRef,
    operationId: 'publish2'
  })
  const receiver = { familyId: other.familyId, copyId }
  const proposal = await b.call('preparation.changePreview', { ...receiver, classRef: v2.classRef })
  expect(JSON.stringify(proposal)).not.toContain('私人背包')
  expect(theirs()[0].sourceFacts.time).toBe('08:00')
  await b.call('preparation.confirmChange', {
    ...receiver,
    expectedVersion: proposal.copyVersion,
    reviewRef: proposal.reviewRef,
    operationId: 'change2',
    decisions: proposal.changes.map((v) => ({ key: v.key, choice: 'apply' }))
  })
  expect(theirs()[0]).toMatchObject({
    taskId: t.taskId,
    done,
    sourceFacts: { time: done ? '08:00' : '07:50' }
  })
  expect(theirs()[0].checklist).toEqual(t.checklist)
  expect(tasks().find((row) => row.familyId === familyId)).toEqual(own)
})
test('采纳四行后退出，重开只续办已核对的剩余行', async () => {
  const { a, b, docs } = setup(),
    { familyId } = await a.call('session.open', {}),
    { familyId: other } = await b.call('session.open', {})
  const s = await a.call('source.save', {
    familyId,
    revision: 0,
    title: '游泳课',
    operationId: 'save',
    reviewedItems: [{ itemId: 'a', scope: 'public', kind: 'item', title: '游泳课', date }]
  })
  const card = await a.call('class.preview', {
    familyId,
    operationId: 'preview',
    sourceId: s.sourceId,
    expectedVersion: 1
  })
  const { classRef } = await a.call('class.activate', {
    familyId,
    operationId: 'activate',
    previewRef: card.previewRef,
    expectedVersion: 1
  })
  const { copyId } = await b.call('checklist.claim', { familyId: other, operationId: 'join', classRef })
  const p = await b.call('preparation.preview', { familyId: other, copyId })
  const original = {
    familyId: other,
    copyId,
    operationId: 'apply',
    expectedVersion: p.version,
    preparation: p
  }
  expect((await b.call('preparation.apply', original)).state).toBe('creating')
  const reopened = await b.call('preparation.preview', { familyId: other, copyId })
  expect(reopened.resume).toEqual(original)
  expect((await b.call('preparation.apply', reopened.resume!)).state).toBe('ready')
  const parent = docs().filter((d) => d.kind === 'task')
  expect(parent).toHaveLength(1)
  expect(parent[0].task.checklist).toHaveLength(p.decisions.length)
})
test('偏好限定本家有效孩子，切代、移除、改名与全家遗忘', async () => {
  const { a, b } = setup(),
    { familyId } = await a.call('session.open', {}),
    { familyId: other } = await b.call('session.open', {})
  const add = async (operationId: string) =>
    a.call('child.save', { familyId, nickname: operationId, operationId, expectedVersion: 0 })
  const childId = (await add('one')).children[0].childId
  const sibling = (await add('two')).children[1].childId
  const pref = {
    familyId,
    childId,
    action: 'water' as const,
    scene: 'outing' as const,
    title: '装保温壶',
    operationId: 'pref',
    expectedVersion: (await a.call('memory.explain', { familyId })).revision
  }
  await a.call('preparation.preference', pref)
  const preview = (childId: string) => a.call('preparation.preview', { familyId, childId, notice })
  expect(JSON.stringify(await preview(childId))).toContain('装保温壶')
  expect(JSON.stringify(await preview(sibling))).not.toContain('装保温壶')
  await expect(b.call('preparation.preview', { familyId: other, notice, childId })).rejects.toThrow(
    'FORBIDDEN'
  )
  await a.call('child.remove', { familyId, childId, expectedVersion: 1, operationId: 'remove' })
  await expect(preview(childId)).rejects.toThrow('FORBIDDEN')
  await expect(a.call('preparation.preference', { ...pref, operationId: 'stale' })).rejects.toThrow(
    'STALE_VERSION'
  )
  expect((await a.call('memory.explain', { familyId })).preferences).toEqual([])
})
test('模型缺字段时仅依据明确的原文补齐，禁止跨组复用行号', async () => {
  const x = {
    date,
    timezone: 'Asia/Shanghai',
    photo: false,
    text: '2027年1月6日早上8点在学校东门集合。1月5日晚上九点前签回执。',
    correction: '更正，集合提前到7:50'
  }
  const model = {
    notice: {
      title: '春游',
      items: [
        { kind: 'meeting', title: '集合' },
        { kind: 'deadline', title: '签回执' }
      ]
    },
    hints: [{ index: 3, kind: 'outdoor' }]
  }
  const data = await runActivities(x, async () => ({ activities: [model] }))
  expect(data.activities[0]).toMatchObject({
    hints: [],
    notice: {
      items: [
        { time: '07:50', place: '学校东门', date: '2027-01-06' },
        { time: '21:00', date: '2027-01-05' }
      ]
    }
  })
  await expect(
    runActivities(x, async () => ({
      activities: [
        { ...model, lines: [0] },
        { ...model, lines: [0, 1] }
      ]
    }))
  ).rejects.toThrow('MANUAL_AVAILABLE')
})
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'
test('模拟包按场次选择，作者私有编辑可恢复，B 家建议不计入待办', async () => {
  const rt = new Runtime(),
    bus = createSchedule(rt)
  const { activities } = await bus.call('notice.parseActivities', {
    text: '周三春游8点学校东门集合\n周四游泳课14:00体育馆集合',
    correction: '春游更正为7:50',
    photo: false,
    date,
    timezone: 'Asia/Shanghai'
  })
  expect(activities.map((a) => a.notice.items[0].time)).toEqual(['07:50', '14:00'])
  const p = await bus.call('preparation.preview', { familyId: 'A', notice })
  p.decisions[0].title = '私人包'
  const s = await bus.call('source.save', {
    familyId: 'A',
    revision: 0,
    title: notice.title,
    operationId: 'm1',
    preparation: p,
    reviewedItems: [{ ...notice.items[0], itemId: 'one', scope: 'public' }]
  })
  const saved = await bus.call('source.read', { familyId: 'A', sourceId: s.sourceId })
  expect(saved.preparation?.decisions[0].title).toBe('私人包')
  const { previewRef } = await bus.call('class.preview', {
    familyId: 'A',
    sourceId: s.sourceId,
    operationId: 'm2',
    expectedVersion: 1
  })
  const { classRef } = await bus.call('class.activate', {
    familyId: 'A',
    operationId: 'm3',
    expectedVersion: 1,
    previewRef
  })
  rt.actor = 'mock-b'
  const { copyId } = await bus.call('checklist.claim', { familyId: 'B', operationId: 'm4', classRef })
  const taskCount = async () => {
    const list = await bus.call('schedule.list', { familyId: 'B' })
    return 'groups' in list ? list.groups.flatMap((g) => g.tasks).length : 0
  }
  expect(await taskCount()).toBe(1)
  const other = await bus.call('preparation.preview', { familyId: 'B', copyId })
  expect(other.decisions[0].title).not.toBe('私人包')
  await bus.call('preparation.apply', {
    familyId: 'B',
    copyId,
    preparation: other,
    operationId: 'm5',
    expectedVersion: 1
  })
  expect(await taskCount()).toBe(1)
  const result = await bus.call('schedule.list', { familyId: 'B' })
  if (!('groups' in result)) throw Error()
  expect(result.groups[0].tasks[0].checklist).toHaveLength(other.decisions.length)
})
test('多活动无指向更正留待确认，中文两点按本组解析', async () => {
  const request = {
    date,
    timezone: 'Asia/Shanghai',
    photo: false,
    text: '周三春游8点学校东门集合\n周四游泳课下午两点在泳池集合',
    correction: '更正，集合提前到7:50'
  }
  const { activities } = await runActivities(request, async () => ({
    activities: [
      { lines: [0, 2], notice, hints: [] },
      {
        lines: [1],
        notice: { title: '游泳课', items: [{ title: '集合', kind: 'meeting', date: '2026-12-31' }] }
      }
    ]
  }))
  expect(activities[0].notice.items[0].time).toBeUndefined()
  expect(activities[0].notice.items[0].candidates).toEqual(['08:00', '07:50'])
  expect(activities[1].notice.items[0].time).toBe('14:00')
})

test('切换权限代次后不能预览本家建议、恢复卡片或重放原保存回执', async () => {
  const { db, a, now } = setup()
  const session = await a.call('session.open', {})
  const { familyId, membershipGeneration } = session
  const preparation = await a.call('preparation.preview', { familyId, notice })
  const input = {
    familyId,
    operationId: 'old',
    revision: 0,
    title: notice.title,
    draftRef: 'old_draft',
    membershipGeneration,
    preparation,
    reviewedItems: notice.items.map((r, i) => ({ ...r, itemId: 'fact' + i, scope: 'public' as const }))
  }
  const saved = await a.call('source.save', input)
  const { service, identity } = await import('../../cloudfunctions/family/core/cloudbase')
  const stale = service(db, identity({ APPID: 'wx48d26c4c06bdfdbe', OPENID: 'a' }), now, undefined, {
    ...session,
    membershipGeneration: membershipGeneration + 1
  })
  await expect(stale.call('preparation.preview', { familyId, sourceId: saved.sourceId })).rejects.toThrow(
    'FORBIDDEN'
  )
  await expect(stale.call('source.save', input)).rejects.toThrow('FORBIDDEN')
  await expect(
    stale.call('source.resolveDraft', { familyId, membershipGeneration, draftRef: input.draftRef })
  ).rejects.toThrow('FORBIDDEN')
  expect((await a.call('source.read', { familyId, sourceId: saved.sourceId })).preparation).toEqual(
    preparation
  )
})
test('同一段内两个日期可以分组，只有指向春游的集合时间被更正', async () => {
  const { activities } = await runActivities(
    {
      date,
      timezone: 'Asia/Shanghai',
      photo: false,
      text: '1月6日春游8点在学校东门集合。1月7日游泳课下午两点在泳池集合。春游集合更正为7:50。'
    },
    async () => ({
      activities: [
        { lines: [0, 2], notice, hints: [] },
        { lines: [1], notice: { title: '游泳课', items: [{ title: '集合', kind: 'meeting' }] } }
      ]
    })
  )
  expect(activities.map((a) => a.notice.items[0].time)).toEqual(['07:50', '14:00'])
})

test('模拟回放保留禁止和已提供事实，不要求自带', async () => {
  const bus = createSchedule(new Runtime())
  const result = await bus.call('notice.parseActivities', {
    text: '周三游泳课下午两点在体育馆集合。场馆提供浴巾，禁止带雨伞。',
    date,
    timezone: 'Asia/Shanghai',
    photo: false
  })
  const { notice } = result.activities[0]
  expect(notice.items[0].time).toBe('14:00')
  expect(notice.items.map((i) => i.title)).toEqual(['集合', '场馆提供浴巾', '禁止带雨伞'])
  const p = await bus.call('preparation.preview', { familyId: 'A', notice })
  expect(p.decisions.map((d) => d.action)).not.toContain('towel')
})
