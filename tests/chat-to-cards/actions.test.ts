import { expect, test } from 'vitest'
import { CommandError, type Bus, type CardKind } from '../../packages/contracts/src'
import { createCard, editRow } from '../../apps/miniprogram/src/services/chat/card'
import { ChatSave } from '../../apps/miniprogram/src/services/chat/save'
import { mockChat } from '../../apps/miniprogram/src/services/mock/notice'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'
import { initialData, Store } from '../../apps/miniprogram/src/services/mock/store'
import { message } from './fixtures'

async function fixture() {
  const rt = new Runtime(),
    store = new Store(initialData([])),
    bus = createSchedule(rt, [], undefined, undefined, store)
  const card = createCard(
    'c',
    (await mockChat(rt, message('明天买文具，立即转发、确认接送、替我报名'))).proposals[0]
  )
  return { rt, store, bus, card }
}
test.each([
  ['home', ''],
  ['list', '发布任务'],
  ['activity', '叫上朋友一起'],
  ['help', '请人帮忙']
])('仅可手动自用 %s', async (kind, label) => {
  const { card, store } = await fixture()
  const { buttons } = await import('../../apps/miniprogram/src/services/chat/actions')
  const draft = { ...card, kind: kind as CardKind }
  expect(buttons(draft, 'idle').map((x) => x.label)).toEqual(['加入日程', ...(label ? [label] : [])])
  expect(
    buttons(draft, 'idle')
      .slice(1)
      .every((x) => x.disabled)
  ).toBe(true)
  expect(buttons(draft, 'unknown')[0].label).toBe('核对结果')
  expect(buttons(draft, 'succeeded')[0].label).toBe('查看日程')
  expect(buttons(draft, 'forbidden')).toEqual([])
  expect(() => editRow(draft, { ...draft.rows[0], scope: 'public' })).toThrow()
  expect(store.data.sources).toHaveLength(0)
  expect(store.data.cards).toHaveLength(0)
  expect(store.data.tasks).toHaveLength(0)
})
test('失败后只重试领取，同号同内容，双击共用步骤，同号换载荷拒绝', async () => {
  const { card, rt, bus, store } = await fixture()
  const ids: string[] = []
  const proxy: Bus = {
    async call(action, input) {
      if (action === 'checklist.claim' && 'operationId' in input) {
        ids.push(input.operationId!)
        if (ids.length === 1) throw new CommandError('OFFLINE')
      }
      return bus.call(action, input)
    }
  }
  const save = new ChatSave(proxy, rt.session(), () => true)
  const first = save.submit(card)
  expect(save.submit(card)).toBe(first)
  await expect(first).rejects.toThrow('OFFLINE')
  expect(store.data.sources).toHaveLength(1)
  expect(ids).toHaveLength(1)
  await expect(save.submit({ ...card, title: '另一件' })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
  await save.submit(card)
  expect(ids).toEqual([ids[0], ids[0]])
  expect(save.steps.map((s) => [s.step, s.status])).toEqual([
    ['source.save', 'succeeded'],
    ['checklist.claim', 'succeeded']
  ])
  expect(new Set(save.steps.map((s) => s.operationId)).size).toBe(2)
  expect(store.data.tasks).toHaveLength(1)
  expect(await bus.call('card.resolve', { familyId: 'A', draftRef: save.draftRef })).toMatchObject({
    state: 'ready',
    actions: ['view']
  })
})
test('回包和核对同时中断，恢复只查不重建', async () => {
  const { card, rt, bus, store } = await fixture()
  let lost = false,
    reads = 0,
    writes = 0
  const proxy: Bus = {
    async call(action, input) {
      if (lost && action === 'source.resolveDraft' && ++reads === 1) throw new CommandError('OFFLINE')
      const result = await bus.call(action, input)
      if (action === 'checklist.claim') {
        writes++
        lost = true
        throw new CommandError('CHECK_STATUS')
      }
      return result
    }
  }
  const save = new ChatSave(proxy, rt.session(), () => true)
  await expect(save.submit(card)).rejects.toThrow()
  expect(save.status).toBe('unknown')
  await save.submit(card)
  expect(save.ready).toBe(true)
  expect(writes).toBe(1)
  expect(store.data.tasks).toHaveLength(1)
})
test('核对已完成的保存时断网，不能退回可写步骤，也不能切家续建', async () => {
  const { card, rt, bus, store } = await fixture()
  let reads = 0,
    active = true
  const proxy: Bus = {
    async call(action, input) {
      if (action === 'card.resolve' && ++reads === 2) throw new CommandError('OFFLINE')
      return bus.call(action, input)
    }
  }
  const save = new ChatSave(proxy, rt.session(), () => active)
  await expect(save.submit(card)).rejects.toThrow()
  expect(save.status).toBe('unknown')
  expect(store.data.tasks).toHaveLength(1)
  active = false
  await expect(save.submit(card)).rejects.toThrow('FORBIDDEN')
  expect(store.data.tasks).toHaveLength(1)
})
test('服务未授予保存步骤，客户端不得继续写', async () => {
  const { card, rt, bus, store } = await fixture()
  const proxy: Bus = {
    async call(action, input) {
      const value = await bus.call(action, input)
      if (action === 'card.resolve') Object.assign(value as object, { actions: [] })
      return value
    }
  }
  const save = new ChatSave(proxy, rt.session(), () => true)
  await expect(save.submit(card)).rejects.toThrow('FORBIDDEN')
  expect(store.data.sources).toHaveLength(0)
  expect(store.data.tasks).toHaveLength(0)
})
test('通道关闭、结果已结束和无分享权限时不显示空按钮，保留自用', async () => {
  const { card } = await fixture()
  const { buttons } = await import('../../apps/miniprogram/src/services/chat/actions')
  for (const kind of ['list', 'help', 'activity'] as const) {
    const draft = { ...card, kind }
    expect(buttons(draft, 'idle', false)).toEqual([{ label: '加入日程', disabled: false }])
    expect(buttons(draft, 'idle', true)[1].disabled).toBe(false)
    expect(buttons(draft, 'unknown', true)[1].disabled).toBe(true)
  }
})
