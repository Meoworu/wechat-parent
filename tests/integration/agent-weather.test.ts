import { expect, test, vi } from 'vitest'
import { weatherTool, forecast } from '../../cloudfunctions/family/agent/tencent-weather'
import { setup } from './schedule-fixture'
import { service, identity } from '../../cloudfunctions/family/core/cloudbase'
import { manual } from '../../packages/contracts/src'
const day = '2026-12-30',
  area = '110108',
  now = Date.parse('2026-12-29T18:00:00+08:00')
const notice = {
  title: '湿地观鸟',
  items: [
    { title: '集合', kind: 'meeting' as const, date: day, time: '07:50', place: '虚构小学东门' },
    { title: '禁止带伞', kind: 'item' as const, date: day }
  ]
}
const trip = { area, minutes: { travel: 20, buffer: 10, ready: 30 }, endTime: '16:00' }
const record = { adcode: 110108, update_time: '2026-12-29 17:00' }
const data = {
  status: 0,
  result: {
    forecast: [
      {
        ...record,
        infos: [
          { date: day, day: { temperature: 21, weather: '晴' }, night: { temperature: 3, weather: '阴' } }
        ],
        indexes: [{ index_date: day, ids: [{ name: '穿衣指数', level: '无意义值' }] }]
      }
    ],
    forecast_hours: [
      {
        ...record,
        infos: [
          { hour: day + ' 07:00:00', info: { temperature: 12, weather: '晴' } },
          { hour: day + ' 15:00:00', info: { temperature: 20, weather: '小雨' } }
        ]
      }
    ]
  }
}
test.each(['ok', 'wrongArea', 'missing', 'expired', 'future', 'invalidIndex', 'rate', 'noHour'])(
  '预报白名单 %s',
  async (mode) => {
    const input = structuredClone(data)
    const d = input.result.forecast[0]
    if (mode === 'wrongArea') d.adcode = 310101
    if (mode === 'missing') d.update_time = ''
    if (mode === 'expired') d.update_time = '2026-12-29 03:00'
    if (mode === 'future') d.update_time = '2026-12-29 19:00'
    if (mode === 'rate') input.status = 429
    if (mode === 'noHour') input.result.forecast_hours[0].infos = []
    const rows = forecast(input, area, day, 'future', now)
    expect(rows.length).toBe(['ok', 'invalidIndex', 'noHour'].includes(mode) ? 1 : 0)
    expect(rows[0]?.dress).toBeUndefined()
    if (mode === 'noHour') expect(forecast(input, area, day, 'hours', now)).toEqual([])
  }
)
test('天气替身只收地区和类型，限频、保护行程、无关通知不请求，迟到结果失权', async () => {
  const f = setup(),
    { a, db } = f
  f.advance(now - f.now())
  const { familyId } = await a.call('session.open', {})
  const read = vi.fn(async (_area: string, _type: string) => data)
  const tool = weatherTool(read, () => now, 2)
  const bus = service(db, identity({ APPID: 'wx48d26c4c06bdfdbe', OPENID: 'a' }), f.now, {
    ...manual,
    weather: tool
  })
  const x = { familyId, trip, notice }
  for (const item of [
    { ...x, trip: { minutes: trip.minutes } },
    { ...x, notice: { title: '回执', items: [{ kind: 'deadline' as const, title: '交回执', date: day }] } },
    { ...x, notice: { ...notice, items: [{ ...notice.items[0], date: '2027-01-12' }] } }
  ])
    await bus.call('preparation.travel', item)
  expect(read).not.toHaveBeenCalled()
  const result = await bus.call('preparation.travel', x)
  expect(result.decisions.map((d) => d.action)).toEqual(
    expect.arrayContaining(['leave', 'wake', 'coat', 'rain'])
  )
  expect(read.mock.calls).toEqual([
    [area, 'future'],
    [area, 'hours']
  ])
  await bus.call('preparation.travel', x)
  expect(read).toHaveBeenCalledTimes(2)
  await expect(
    bus.call('preparation.travel', { ...x, trip: { ...trip, area: '虚构小学东门' } })
  ).rejects.toThrow('INVALID_INPUT')
  const delayed = service(db, identity({ APPID: 'wx48d26c4c06bdfdbe', OPENID: 'a' }), f.now, {
    ...manual,
    weather: async () => {
      await a.call('task.create', { familyId, operationId: 'alter', title: '另一件', localItemId: 'another' })
      return []
    }
  })
  await expect(delayed.call('preparation.travel', x)).rejects.toThrow('STALE_VERSION')
})
test('出行预览不改原日程，确认后只在本人家庭，重复提交、忘记本地城市和跨家保护', async () => {
  const f = setup(),
    { a, b } = f
  const { familyId } = await a.call('session.open', {})
  const other = await b.call('session.open', {})
  const defaults = await a.call('preparation.defaults', { familyId })
  await a.call('preparation.saveDefaults', {
    familyId,
    trip,
    operationId: 'save-local',
    expectedVersion: defaults.revision
  })
  expect((await b.call('preparation.defaults', { familyId: other.familyId })).trip).toBeUndefined()
  const data = await a.call('preparation.defaults', { familyId })
  expect(data.trip?.area).toBe(area)
  await a.call('memory.forget', { familyId, operationId: 'forget', expectedVersion: data.revision })
  expect((await a.call('preparation.defaults', { familyId })).trip).toBeUndefined()
  const source = await a.call('source.save', {
    familyId,
    title: '春游',
    operationId: 'spring',
    revision: 0,
    reviewedItems: [{ ...notice.items[0], scope: 'public', itemId: 'meet' }]
  })
  await a.call('checklist.claim', {
    familyId,
    sourceId: source.sourceId,
    operationId: 'get',
    expectedVersion: 1
  })
  const task = async () =>
    ((await a.call('schedule.list', { familyId })) as import('../../packages/contracts/src').Schedule)
      .groups[0].tasks[0]
  const { taskId, version } = await task()
  const p = await a.call('preparation.travel', { familyId, trip, taskId })
  expect((await task()).checklist?.length ?? 0).toBe(0)
  const x = { familyId, taskId, reviewRef: p.reviewRef!, expectedVersion: version, operationId: 'adopt' }
  await expect(b.call('preparation.confirmTrip', { ...x, familyId: other.familyId })).rejects.toThrow()
  await a.call('preparation.confirmTrip', x)
  await a.call('preparation.confirmTrip', x)
  expect((await task()).checklist?.map((c) => c.time)).toEqual(['06:50', '07:20'])
  expect(
    JSON.stringify(
      await a.call('class.preview', {
        familyId,
        sourceId: source.sourceId,
        expectedVersion: 1,
        operationId: 'publish'
      })
    )
  ).not.toMatch(/07:20|06:50|110108/)
})
test('模拟春游分开核对，缺少预报不编造降雨，关闭建议仍能手填', async () => {
  const { Runtime } = await import('../../apps/miniprogram/src/services/mock/runtime')
  const { createSchedule } = await import('../../apps/miniprogram/src/services/mock/schedule')
  const rt = new Runtime(),
    bus = createSchedule(rt)
  const r = await bus.call('preparation.travel', { familyId: 'A', taskId: 'd', trip })
  expect(r.weather).toBe('unavailable')
  expect(r.decisions.map((d) => d.time)).toContain('07:20')
  expect(JSON.stringify(r)).not.toContain('下雨')
  rt.agentAvailable = false
  await expect(bus.call('preparation.travel', { familyId: 'A', taskId: 'd', trip })).rejects.toThrow()
  expect(
    (
      await bus.call('task.create', {
        familyId: 'A',
        operationId: 'hand',
        title: '手填',
        localItemId: 'hand'
      })
    ).task.title
  ).toBe('手填')
})
