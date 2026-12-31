import { expect, test } from 'vitest'
import { noticeSchema, parse, temporaryUpload } from '../../packages/contracts/src'
import cases from '../../specs/001-family-schedule/contracts/cases.json'

test('通知只能返回事实，拒绝无效日期、权限、空白事项及未标注的冲突', () => {
  const row = { kind: 'meeting', title: '集合', date: '2026-12-30' }
  for (const extra of [{ date: '2026-02-30' }, { role: 'owner' }, { childId: 'a' },
    { title: cases[2].input.text }, { time: '24:95' }, { candidates: ['07:00','08:00'], time: '07:00' }]) {
    expect(() => parse(noticeSchema, { title: '春游', items: [{ ...row, ...extra }] })).toThrow()
  }
  expect(() => parse(temporaryUpload, { uploadId: 'a', ownerId: '', attempts: -1 })).toThrow()
})
test('保留候选时间，不擅自确认', () => {
  const row = { kind: 'meeting', title: '集合', candidates: ['08:00','09:00'] }
  expect(parse(noticeSchema, { title: '春游', items: [row] }).items).toEqual([row])
})

import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'
import { pending } from '../../packages/contracts/src'
const runtime = new Runtime()
const bus = createSchedule(runtime, [])
const run = (text: string, correction = '', photo = false) =>
  bus.call('notice.parse', { text, correction, date: runtime.today(), timezone: 'Asia/Shanghai', photo })
test('01 原文、追加更正和截图，不带原文和家庭安排', async () => {
  const [text, correction] = cases[0].input.text!.split('更正')
  expect((await run(text)).items[0].time).toBe('08:00')
  const result = await run(text, correction)
  expect(result.items[0]).toMatchObject({ time: '07:50', place: '学校东门', date: '2026-12-30' })
  expect(result.items[1]).toMatchObject({ time: '21:00', date: '2026-12-29' })
  expect(JSON.stringify(result)).not.toMatch(/08:00|原文|装书包|家庭/)
  expect(await run(cases[0].input.text!)).toEqual(result)
  expect((await run('', correction, true)).items).toEqual(result.items)
  expect(runtime.uploads.size).toBe(0)
})
test('02 冲突保留两项候选，03 空白不提交', async () => {
  const row = (await run(cases[1].input.text!)).items[0]
  expect(row.candidates).toEqual(['08:00','09:00'])
  expect(pending(row)).toBe('时间、地点')
  await expect(run('  ')).rejects.toThrow('INVALID_INPUT')
})
test('04–05 超时和清理重试', async () => {
  runtime.parseFault = 'timeout'
  await expect(run('周三春游')).rejects.toThrow('MANUAL_AVAILABLE')
  runtime.parseFault = 'cleanup'
  await expect(run('', '', true)).rejects.toThrow('MANUAL_AVAILABLE')
  expect(runtime.cleanupRetries).toBe(1)
  expect(runtime.uploads.size).toBe(0)
})
test('只更正地点不改时间，下一周日期与矛盾地点不猜测', async () => {
  const result = await run('周三春游，8点学校东门集合。周二晚9点前签回执。','地点改为学校西门')
  expect(result.items[0]).toMatchObject({ time:'08:00',place:'学校西门' })
  expect(result.items[1].time).toBe('21:00')
  const row = (await run('下周三学校东门集合，学校西门集合。')).items[0]
  expect(row.date).toBeUndefined()
  expect(row.place).toBeUndefined()
})
