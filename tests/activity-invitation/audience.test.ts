import { expect, test } from 'vitest'
import { cases } from './fixtures'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'
import { activePage } from '../../apps/miniprogram/src/services/activity/client'
import { partyCount } from '../../apps/miniprogram/src/services/activity/share'
test('模拟发布与本人回复，先失联再重读，改答不重计，失权清空', async () => {
  const rt = new Runtime(),
    bus = createSchedule(rt)
  const { title, date, time } = cases.activity
  const { task } = await bus.call('task.create', {
    familyId: 'A',
    operationId: 't',
    localItemId: 'm',
    homeSchedule: { date, time, precision: 'minute' },
    title
  })
  const preview = await bus.call('activity.preview', {
    familyId: 'A',
    operationId: 'p',
    taskVersion: task.version,
    taskId: task.taskId,
    publicFields: cases.activity
  })
  const { ref, activityId } = await bus.call('activity.publish', {
    familyId: 'A',
    operationId: 'a',
    previewRef: preview.previewRef,
    expectedVersion: 1
  })
  rt.actor = 'mock-b'
  const counts = partyCount(['me', 'me', 'dad'], ['s', 's'], 0, 1)
  expect(counts).toEqual({ adults: 2, children: 2 })
  rt.nextWrite = 'loseReply'
  const first = {
    ref,
    operationId: 'first',
    arrangementRevision: 1,
    choice: 'yes' as const,
    alias: '小林',
    expectedResponseVersion: 0,
    ...counts
  }
  await expect(bus.call('activity.reply', first)).rejects.toThrow('CHECK_STATUS')
  expect((await bus.call('activity.open', { ref })).total).toBe(4)
  expect((await bus.call('activity.reply', first)).total).toBe(4)
  await expect(bus.call('activity.summary', { activityId })).rejects.toThrow('FORBIDDEN')
  await bus.call('activity.reply', {
    ref,
    alias: '小林',
    operationId: 'no',
    expectedResponseVersion: 1,
    arrangementRevision: 1,
    choice: 'no'
  })
  const scope = activePage(),
    current = scope.start()
  scope.clear()
  rt.actor = 'mock-owner'
  expect(current()).toBeFalsy()
  const s = await bus.call('activity.summary', { activityId })
  expect(s.counts.declined).toBe(1)
  expect(s.total).toBe(0)
  expect(JSON.stringify(s)).not.toMatch(/actorId|familyId|mock-b|member/)
})
test('模拟个人授权的独占、超时未知、重扫和取消失效', async () => {
  const { Store, initialData } = await import('../../apps/miniprogram/src/services/mock/store')
  const { scanDue } = await import('../../apps/miniprogram/src/services/mock/collaboration')
  for (const cancel of [false, true]) {
    const rt = new Runtime(),
      store = new Store(initialData([])),
      bus = createSchedule(rt, [], undefined, undefined, store)
    const { title, date, time } = cases.activity
    const { task } = await bus.call('task.create', {
      familyId: 'A',
      operationId: 't',
      localItemId: 'm',
      homeSchedule: { date, time, precision: 'minute' },
      title
    })
    const preview = await bus.call('activity.preview', {
      familyId: 'A',
      operationId: 'p',
      taskVersion: task.version,
      taskId: task.taskId,
      publicFields: cases.activity
    })
    const { ref } = await bus.call('activity.publish', {
      familyId: 'A',
      operationId: 'a',
      previewRef: preview.previewRef,
      expectedVersion: 1
    })
    rt.actor = 'mock-b'
    const base = { ref, arrangementRevision: 1, alias: '小林' }
    await bus.call('activity.reply', {
      ...base,
      operationId: 'yes',
      choice: 'yes',
      expectedResponseVersion: 0,
      adults: 1,
      children: 0
    })
    const { personalId } = await bus.call('activity.join', {
      ref,
      operationId: 'mine',
      arrangementRevision: 1,
      expectedResponseVersion: 1,
      targetKind: 'personal',
      intent: 'join',
      expectedTargetVersion: 0,
      expectedLinkVersion: 0,
      version: 1
    })
    const x = { personalId: personalId! }
    await bus.call('reminder.enable', {
      ...x,
      operationId: 'enable',
      expectedVersion: 1,
      generation: 0,
      fireAt: rt.now().getTime() + 1000,
      authorization: 'accepted',
      templateKey: 'once'
    })
    if (cancel)
      await bus.call('activity.reply', {
        ...base,
        operationId: 'no',
        choice: 'no',
        expectedResponseVersion: 1
      })
    rt.setTime(rt.now().getTime() + 2000)
    let calls = 0
    const scan = () =>
      scanDue(store, rt, async () => {
        calls++
        return 'unknown'
      })
    await Promise.all([scan(), scan()])
    await scan()
    expect(calls).toBe(cancel ? 0 : 1)
    if (!cancel) expect((await bus.call('reminder.options', x)).state).toBe('unknown')
  }
})
