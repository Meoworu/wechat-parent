import { test, expect, vi } from 'vitest'
vi.mock('@tarojs/taro', () => ({ default: {} }))
import { setup } from './schedule-fixture'
import { AiHandoff } from '../../apps/miniprogram/src/services/ai-handoff'
import { AiReviewSession } from '../../apps/miniprogram/src/services/ai-review'
import { query } from '../../apps/miniprogram/src/services/chat/query'
import type { Bus, Schedule } from '../../packages/contracts/src'
import { outing } from '../activity-invitation/fixtures'
test('旧微信 AI 冷热重开、乱序接力、展开、重发、打卡、切家与状态查询零解析', async () => {
  const f = setup(),
    relay = new AiHandoff(),
    calls: string[] = []
  const bus: Bus = {
    call(action, input) {
      calls.push(action)
      return f.a.call(action, input)
    }
  }
  const session = await bus.call('session.open', {}),
    { familyId } = session
  const cards: unknown[] = []
  const event = (pageId: number) => ({
    pageId,
    query: 'mode=wechatAI',
    path: '/pages/review/index',
    payload: {
      schemaVersion: 1,
      draftRef: 'legacy' + pageId,
      createdAt: new Date(f.now()).toISOString(),
      notice: {
        title: '春游',
        items: [
          { kind: 'meeting', title: '集合', place: '东门', date: '2026-12-30', time: '08:00' },
          { kind: 'item', title: '带水壶', date: '2026-12-30' }
        ]
      }
    }
  })
  relay.receive(event(2))
  relay.wait(1, (v) => cards.push(v))
  relay.wait(2, (v) => cards.push(v))
  relay.receive(event(1))
  relay.receive(event(2))
  expect(cards.map((c) => (c as { draftRef: string }).draftRef)).toEqual(['legacy2', 'legacy1'])
  const open = () => new AiReviewSession(bus, session, cards[0], () => true, f.now)
  const first = open()
  await first.resolve()
  await first.submit(first.review, 'join')
  const second = open()
  await second.resolve()
  expect(second.claim?.copyId).toBe(first.claim?.copyId)
  const { sourceId, revision } = second.review
  const base = { sourceId: sourceId!, familyId, expectedVersion: revision }
  const p = await bus.call('class.preview', { ...base, operationId: 'preview', disclosureVersion: 1 })
  const activate = { familyId, expectedVersion: revision, previewRef: p.previewRef, operationId: 'publish' }
  const card = await bus.call('class.activate', activate)
  expect((await bus.call('class.activate', activate)).classRef).toBe(card.classRef)
  const read = async () =>
    ((await bus.call('schedule.list', { familyId })) as Schedule).groups.flatMap((g) => g.tasks)
  const t = (await read())[0]
  await bus.call('task.check', {
    familyId,
    taskId: t.taskId,
    itemId: t.checklist![0].itemId,
    operationId: 'check',
    done: true,
    expectedVersion: 0
  })
  expect((await read())[0].checklist![0].done).toBe(true)
  expect((await query(bus, session, 'claims', '', { sourceId, revision }, () => true)).label).toBe('查看领取')
  const other = await f.b.call('session.open', {})
  const [m] = (await f.b.call('family.roster', { familyId: other.familyId })).caregivers
  const { inviteRef } = await f.b.call('invite.create', {
    familyId: other.familyId,
    caregiverId: m.caregiverId,
    operationId: 'inv',
    expectedVersion: 1
  })
  await bus.call('invite.join', { inviteRef, operationId: 'join', expectedVersion: 1 })
  await bus.call('family.select', { familyId: other.familyId, operationId: 'switch' })
  await expect(open().resolve()).rejects.toThrow('FORBIDDEN')
  expect(calls.filter((a) => /parse|analyze|recognize/i.test(a))).toEqual([])
  expect(calls.filter((a) => a === 'source.save')).toHaveLength(1)
  relay.reset()
})
test('停用全部对外创建后仍能读旧卡、核对和取消，人工日程可用', async () => {
  const f = await outing(),
    { ref, activityId } = await f.activate()
  const old = await f.publish(),
    pending = await f.preview('pending')
  try {
    for (const key of [
      'ORANGE_HELP',
      'ORANGE_ACTIVITY',
      'ORANGE_PUBLICATION',
      'ORANGE_PREPARATION',
      'ORANGE_TRAVEL',
      'ORANGE_FOLLOWUP'
    ])
      vi.stubEnv(key, 'off')
    const { a, familyId } = f
    expect(await a.call('sharing.capabilities', {})).toEqual({ help: false, list: false, activity: false })
    await expect(a.call('class.activate', pending)).rejects.toThrow('UNAVAILABLE')
    await expect(a.call('activity.preview', { ...f.draft, operationId: 'again' })).rejects.toThrow(
      'UNAVAILABLE'
    )
    await expect(
      a.call('help.prepare', {
        familyId,
        taskId: f.task.taskId,
        expectedVersion: 1,
        operationId: 'again',
        instruction: '在东门等'
      })
    ).rejects.toThrow('UNAVAILABLE')
    expect((await a.call('class.open', { classRef: old.classRef })).list.title).toBe('春游')
    expect((await a.call('activity.status', { ref })).status).toBe('open')
    const base = { activityId, expectedVersion: 1, familyId }
    const { reviewRef } = await a.call('activity.changePreview', { ...base, intent: 'cancel' })
    expect((await a.call('activity.cancel', { ...base, reviewRef, operationId: 'undo' })).status).toBe(
      'cancelled'
    )
    await a.call('task.create', { familyId, title: '手填', operationId: 'manual', localItemId: 'manual' })
  } finally {
    vi.unstubAllEnvs()
  }
})
