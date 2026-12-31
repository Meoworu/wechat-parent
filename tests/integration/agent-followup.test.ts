import { test, expect, vi } from 'vitest'
import { setup } from './schedule-fixture'
import { identity, service } from '../../cloudfunctions/family/core/cloudbase'
import { manual, type Forecast, type Schedule } from '../../packages/contracts/src'
const area = '110108',
  date = '2026-12-30'
async function fixture() {
  const f = setup(),
    { a, db } = f
  const { familyId } = await a.call('session.open', {})
  const source = await a.call('source.save', {
    familyId,
    operationId: 's',
    title: '户外春游',
    revision: 0,
    reviewedItems: [
      {
        kind: 'meeting',
        itemId: 'main',
        title: '户外春游',
        date,
        time: '08:00',
        place: '东门',
        scope: 'public'
      },
      { kind: 'item', itemId: 'water', title: '水壶', date, scope: 'public' }
    ]
  })
  const { copyId } = await a.call('checklist.claim', {
    familyId,
    sourceId: source.sourceId,
    operationId: 'c',
    expectedVersion: 1
  })
  const task = async () =>
    ((await a.call('schedule.list', { familyId })) as Schedule).groups.flatMap((g) => g.tasks)[0]
  const { taskId, version } = await task()
  const p = await a.call('preparation.travel', {
    familyId,
    taskId,
    trip: { area, minutes: { travel: 20, buffer: 10 } }
  })
  await a.call('preparation.confirmTrip', {
    familyId,
    taskId,
    operationId: 't',
    expectedVersion: version,
    reviewRef: p.reviewRef!
  })
  const base = { familyId, copyId }
  const weather = vi.fn(async (): Promise<Forecast[]> => [
    { area, date, source: '腾讯位置服务', precision: 'day', updatedAt: f.now(), weather: '小雨' }
  ])
  const bus = service(db, identity({ APPID: 'wx48d26c4c06bdfdbe', OPENID: 'a' }), f.now, {
    ...manual,
    weather
  })
  const check = (retry = false) => bus.call('preparation.check', { ...base, retry })
  return { ...f, base, check, weather, task, taskId }
}
test('窗口争抢，重复采纳与次日抑制，不存预报正文', async () => {
  const { a, check, task, base, advance, weather, docs } = await fixture()
  expect((await check()).state).toBe('outside')
  advance(9 * 3600000)
  await Promise.all([check(), check()])
  const r = await check()
  expect(r.window).toBe('eve')
  expect(weather).toHaveBeenCalledTimes(1)
  expect(r.pending.map((p) => p.action)).toEqual(['rain'])
  expect(JSON.stringify(docs().filter((d) => d.kind === 'followUp'))).not.toContain('小雨')
  const x = {
    ...base,
    operationId: 'accept',
    expectedVersion: r.revision,
    digest: r.digest!,
    actionKey: r.pending[0].actionKey,
    choice: 'apply' as const
  }
  await Promise.all([a.call('preparation.resolve', x), a.call('preparation.resolve', x)])
  expect((await task()).checklist!.filter((c) => c.title.includes('雨衣'))).toHaveLength(1)
  advance(7 * 3600000)
  expect((await check()).pending).toEqual([])
  expect(weather).toHaveBeenCalledTimes(2)
})
test('超时租约重抢，旧预报不落地且仅手动重试，打卡竞争保护', async () => {
  const { a, base, advance, weather, check, taskId } = await fixture()
  advance(9 * 3600000)
  let release!: () => void
  const blocked = new Promise<void>((ok) => (release = ok))
  weather.mockImplementationOnce(async () => {
    await blocked
    return []
  })
  const slow = check().catch((e) => e.message)
  await vi.waitFor(() => expect(weather).toHaveBeenCalled())
  expect((await check()).state).toBe('running')
  advance(31000)
  weather.mockResolvedValueOnce([
    { area, date, source: '腾讯位置服务', precision: 'day', updatedAt: 0, weather: '雨' }
  ])
  expect((await check()).state).toBe('failed')
  release()
  expect(await slow).toBe('STALE_VERSION')
  expect((await check()).state).toBe('failed')
  const r = await check(true)
  expect(r.state).toBe('done')
  await a.call('task.check', {
    familyId: base.familyId,
    taskId,
    itemId: 'water',
    expectedVersion: 0,
    operationId: 'water',
    done: true
  })
  await expect(
    a.call('preparation.resolve', {
      ...base,
      operationId: 'late',
      expectedVersion: r.revision,
      digest: r.digest!,
      actionKey: r.pending[0].actionKey,
      choice: 'apply'
    })
  ).rejects.toThrow('STALE_VERSION')
})
test('跨家禁止，改时列出出发影响，明确取消后停止复查并保留已完成子项', async () => {
  const { a, b, base, taskId, check, advance, weather, docs } = await fixture()
  await expect(
    b.call('preparation.check', { ...base, familyId: (await b.call('session.open', {})).familyId })
  ).rejects.toThrow('FORBIDDEN')
  const p = await a.call('preparation.changePreview', {
    ...base,
    patches: [{ itemId: 'main', field: 'time', after: '09:00' }]
  })
  expect(p.changes.some((d) => d.after?.time === '08:30')).toBe(true)
  const x = {
    ...base,
    operationId: 'change',
    expectedVersion: p.copyVersion,
    reviewRef: p.reviewRef,
    decisions: p.changes.map((d) => ({ key: d.key, choice: 'apply' as const }))
  }
  await a.call('preparation.confirmChange', x)
  await a.call('preparation.confirmChange', x)
  await a.call('task.check', {
    familyId: base.familyId,
    taskId,
    itemId: 'water',
    expectedVersion: 0,
    operationId: 'water',
    done: true
  })
  const cancel = await a.call('preparation.changePreview', { ...base, cancel: true })
  await a.call('preparation.confirmChange', {
    ...base,
    operationId: 'cancel',
    expectedVersion: cancel.copyVersion,
    reviewRef: cancel.reviewRef,
    decisions: cancel.changes.map((d) => ({ key: d.key, choice: 'apply' }))
  })
  advance(9 * 3600000)
  expect((await check()).state).toBe('cancelled')
  expect(weather).not.toHaveBeenCalled()
  expect(docs().find((d) => d.task?.taskId === taskId).task.checklist[0].done).toBe(true)
})

test('模拟重开前晚、忽略后次日和停止，复查不改分工', async () => {
  const { Runtime } = await import('../../apps/miniprogram/src/services/mock/runtime')
  const { createSchedule } = await import('../../apps/miniprogram/src/services/mock/schedule')
  const { spring } = await import('../../apps/miniprogram/src/services/mock/schedule')
  const { Store } = await import('../../apps/miniprogram/src/services/mock/store')
  const { groupedSpring } = await import('../../apps/miniprogram/src/services/mock/scenes')
  const rt = new Runtime(),
    store = new Store(groupedSpring(spring())),
    bus = createSchedule(rt, [], manual, undefined, store)
  rt.eveRain = true
  rt.setTime(Date.parse('2026-12-29T19:00:00+08:00'))
  const target = { familyId: 'A', copyId: 'spring' }
  const r = await bus.call('preparation.check', target)
  expect(r.window).toBe('eve')
  await bus.call('preparation.resolve', {
    ...target,
    digest: r.digest!,
    expectedVersion: r.revision,
    operationId: 'ignore',
    actionKey: r.pending[0].actionKey,
    choice: 'ignore'
  })
  rt.advanceDay()
  rt.setTime(Date.parse('2026-12-30T06:00:00+08:00'))
  expect(
    (await createSchedule(rt, [], manual, undefined, store).call('preparation.check', target)).pending
  ).toEqual([])
  expect(r.targets.some((t) => t.taskId === 'd')).toBe(true)
  const p = await bus.call('preparation.changePreview', { ...target, cancel: true })
  await bus.call('preparation.confirmChange', {
    ...target,
    operationId: 'stop',
    expectedVersion: p.copyVersion,
    reviewRef: p.reviewRef,
    decisions: p.changes.map((d) => ({ key: d.key, choice: 'apply' }))
  })
  expect((await bus.call('preparation.check', target)).state).toBe('cancelled')
})
test('手改后原票失效，确认取消使旧帮助和提醒失效，取消本身不代发', async () => {
  for (const flow of ['help', 'reminder']) {
    const f = await fixture(),
      { a, b, base, task, taskId } = f,
      { familyId } = base
    const target = { familyId, taskId }
    const cancel = () => a.call('preparation.changePreview', { ...base, cancel: true })
    const p = await cancel()
    await a.call('task.edit', {
      ...target,
      operationId: 'edit',
      title: '户外春游（本家）',
      expectedVersion: (await task()).version
    })
    const confirm = (v: typeof p) =>
      a.call('preparation.confirmChange', {
        ...base,
        expectedVersion: v.copyVersion,
        reviewRef: v.reviewRef,
        operationId: 'stop',
        decisions: v.changes.map((d) => ({ key: d.key, choice: 'apply' }))
      })
    await expect(confirm(p)).rejects.toThrow('STALE_VERSION')
    if (flow === 'help') {
      const d = await a.call('help.prepare', {
        ...target,
        expectedVersion: (await task()).version,
        instruction: '请在北门等',
        operationId: 'hp'
      })
      const { ref } = await a.call('help.activate', {
        previewRef: d.previewRef,
        expectedVersion: d.version,
        operationId: 'start'
      })
      await b.call('help.respond', { ref, willing: true, displayAlias: '临时', operationId: 'reply' })
      const v = await cancel()
      expect(v.changes.some((d) => d.handoff)).toBe(true)
      await confirm(v)
      await expect(
        b.call('help.respond', { ref, willing: true, displayAlias: '临时', operationId: 'retry' })
      ).rejects.toThrow()
    } else {
      const { caregiverId } = (await a.call('family.roster', { familyId })).caregivers[0]
      await a.call('caregiver.bindSelf', { familyId, caregiverId, expectedVersion: 1, operationId: 'bind' })
      await a.call('assignment.choose', {
        ...target,
        expectedVersion: (await task()).version,
        caregiverId,
        operationId: 'who',
        intent: 'once'
      })
      const r = await a.call('reminder.options', target)
      await a.call('reminder.enable', {
        ...target,
        expectedVersion: r.version,
        generation: r.generation,
        operationId: 'enable',
        fireAt: f.now() + 500,
        authorization: 'accepted',
        templateKey: 'once'
      })
      await confirm(await cancel())
      expect(f.docs().find((d) => d.kind === 'reminder').state).toBe('cancelled')
    }
  }
})
test('模拟已停止事项不可由详情旧页面重新打卡', async () => {
  const { Runtime } = await import('../../apps/miniprogram/src/services/mock/runtime')
  const { createSchedule, spring } = await import('../../apps/miniprogram/src/services/mock/schedule')
  const { Store } = await import('../../apps/miniprogram/src/services/mock/store')
  const { groupedSpring } = await import('../../apps/miniprogram/src/services/mock/scenes')
  const rt = new Runtime(),
    store = new Store(groupedSpring(spring())),
    bus = createSchedule(rt, [], manual, undefined, store)
  const target = { familyId: 'A', copyId: 'spring' }
  const p = await bus.call('preparation.changePreview', { ...target, cancel: true })
  await bus.call('preparation.confirmChange', {
    ...target,
    operationId: 'stop',
    expectedVersion: p.copyVersion,
    reviewRef: p.reviewRef,
    decisions: p.changes.map((d) => ({ key: d.key, choice: 'apply' }))
  })
  await expect(
    bus.call('task.setDone', {
      familyId: 'A',
      taskId: 'd',
      done: true,
      expectedVersion: 0,
      operationId: 'old'
    })
  ).rejects.toThrow()
})
test.each(['ORANGE_AUTO', 'ORANGE_PREPARATION', 'ORANGE_TRAVEL', 'ORANGE_WEATHER', 'ORANGE_FOLLOWUP'])(
  '%s 逐项关停仍可手填和打卡',
  async (flag) => {
    const f = await fixture(),
      { a, base, weather, check, taskId } = f
    const { familyId } = base
    try {
      vi.stubEnv(flag, 'off')
      f.advance(9 * 3600000)
      if (flag === 'ORANGE_AUTO')
        expect((await a.call('memory.explain', { familyId })).autoEnabled).toBe(false)
      if (flag === 'ORANGE_PREPARATION' || flag === 'ORANGE_TRAVEL') {
        await expect(a.call('preparation.travel', { familyId, taskId, trip: { area } })).rejects.toThrow(
          'MANUAL_AVAILABLE'
        )
      }
      if (flag === 'ORANGE_WEATHER') {
        const { tencentWeather } = await import('../../cloudfunctions/family/agent/tencent-weather')
        const network = vi.fn()
        vi.stubGlobal('fetch', network)
        expect(await tencentWeather(familyId, 'a', [{ date, area, hours: true }])).toEqual([])
        expect(network).not.toHaveBeenCalled()
      }
      if (flag === 'ORANGE_PREPARATION' || flag === 'ORANGE_FOLLOWUP' || flag === 'ORANGE_TRAVEL') {
        expect((await check()).pending).toEqual([])
        expect(weather).not.toHaveBeenCalled()
      }
      const { task } = await a.call('task.create', {
        familyId,
        operationId: 'add',
        localItemId: 'extra',
        title: '自备运动鞋'
      })
      await a.call('task.setDone', {
        familyId,
        taskId: task.taskId,
        operationId: 'done',
        done: true,
        expectedVersion: 0
      })
      expect(
        ((await a.call('schedule.list', { familyId })) as Schedule).groups
          .flatMap((g) => g.tasks)
          .find((t) => t.taskId === task.taskId)?.done
      ).toBe(true)
    } finally {
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    }
  }
)
