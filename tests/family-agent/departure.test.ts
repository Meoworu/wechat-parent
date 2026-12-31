import { expect, test } from 'vitest'
import { depart, packing, conflicts } from '../../packages/family-agent/src/departure'
const day = '2027-01-02'
const now = Date.parse('2027-01-01T09:00:00+08:00')
test('起床、出发和跨日，缺值不猜，过期不写过去的提醒', () => {
  const minutes = { travel: 20, buffer: 10, ready: 30 }
  expect(depart(day, '07:50', minutes, now)).toMatchObject({
    leave: { time: '07:20' },
    wake: { time: '06:50' }
  })
  expect(depart(day, '07:40', minutes, now)).toMatchObject({
    leave: { time: '07:10' },
    wake: { time: '06:40' }
  })
  expect(depart(day, '00:05', minutes, now).leave).toEqual({ date: '2027-01-01', time: '23:35' })
  expect(depart(day, '07:50', { travel: 20, buffer: 10 }, now).wake).toBeUndefined()
  expect(depart(day, '07:50', { buffer: 0 }, now).leave).toBeUndefined()
  expect(depart(day, '07:50', minutes, now + 86400000)).toEqual({ late: true })
  expect(
    conflicts('A', 'dad', now, [
      { familyId: 'B', caregiverId: 'dad', at: now, title: '外家' },
      { familyId: 'A', caregiverId: 'dad', at: now + 300000, title: '送二宝' }
    ])
  ).toEqual(['送二宝'])
})
test('低温回暖、时段雨、禁伞和缺报；无依据不写清晨温度', () => {
  const day = {
    area: '110108',
    source: '腾讯位置服务' as const,
    date: '2027-01-02',
    precision: 'day' as const,
    updatedAt: now,
    weather: '晴',
    high: 23
  }
  const hours = [
    { ...day, precision: 'hour' as const, hour: 7, temperature: 12 },
    { ...day, precision: 'hour' as const, hour: 15, temperature: 20, weather: '小雨' }
  ]
  const plan = packing([day, ...hours], '穿校服，禁止带伞')
  expect(plan.map((x) => x.action)).toEqual(expect.arrayContaining(['rain', 'coat']))
  expect(JSON.stringify(plan)).toContain('下午')
  expect(JSON.stringify(plan)).not.toContain('雨伞')
  expect(packing([day], '')).toEqual([])
  expect(packing([{ ...day, weather: '雨' }], '学校提供雨衣，禁止带伞')).toEqual([])
  expect(packing([{ ...day, weather: '雨' }], '')[0].reason).not.toMatch(/下午|上午/)
})
