import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { aiNoticeInput, aiNoticePayload, parse, pending, safeParse } from '../../packages/contracts/src'

const draft = require('../../apps/miniprogram/src/skills/notice/apis/draftNotice.js')
const card = JSON.parse(readFileSync('specs/001-family-schedule/contracts/wechat-ai.md', 'utf8')
  .split('```json')[1].split('```')[0])
const { notice } = card
const rows = notice.items
const withRow = (row: unknown) => ({ notice: { title: '春游', items: [row] } })
const relative = { ...withRow({ title: '集合', kind: 'meeting', time: '07:50' }),
  dateHints: [{ index: 0, label: '明天' }] }

test('AI-01 原文和更正只改变集合时间，每次结果重开复用引用，另一次整理独立', async () => {
  const original = { ...notice, items: [{ ...rows[0], time: '08:00' }, ...rows.slice(1)] }
  const refs = new Set()
  for (const input of [original, notice, notice]) {
    const result = await draft({ notice: input })
    expect(result.isError).toBe(false)
    expect(result.structuredContent).toEqual({ notice: input })
    const { payload, query } = result.handoff()
    expect(query).toBe('mode=wechatAI')
    expect(result.handoff()).toEqual({ query, payload })
    expect(parse(aiNoticePayload, payload).notice).toEqual(input)
    expect(payload.notice.items[1].time).toBe('21:00')
    refs.add(payload.draftRef)
  }
  expect(refs.size).toBe(3)
})

test('AI-03 冲突候选和相对日期留待核对，提示不进公开字段', async () => {
  for (const input of [relative, withRow({ title: '集合', kind: 'meeting', candidates: ['08:00', '09:00'] }),
    withRow({ title: ' 带水壶 ', kind: 'item', date: '2028-02-29' })]) {
    const result = await draft(input)
    const checked = parse(aiNoticeInput, input)
    expect(result.structuredContent).toEqual({ notice: checked.notice })
    const payload = parse(aiNoticePayload, result.handoff().payload)
    expect(payload).toMatchObject(checked)
    if (input === relative) expect(pending(payload.notice.items[0])).toContain('日期')
  }
})

const hint = relative.dateHints[0]
const invalid = [
  {}, { notice: [notice, notice] }, { notice, activities: [notice] }, { notice: { ...notice, title: '  ' } },
  { notice: { ...notice, items: [] } }, { notice: { ...notice, items: Array(31).fill(rows[0]) } },
  { notice, familyId: 'A' }, { notice, draftRef: 'fake' }, { notice, createdAt: card.createdAt },
  ...[{ title: ' ' }, { title: '长'.repeat(81) }, { date: '2026-02-29' }, { time: '24:00' },
    { scope: 'home' }, { actorId: 'x' }, { childId: 'x' }, { place: '电话 13800000000' },
    { place: '幸福小区3栋502室' }, { candidates: ['07:50','08:00'] }].map(x => withRow({ ...rows[0], ...x })),
  withRow({ title: '集合', kind: 'meeting', candidates: ['08:00','08:00'] }),
  ...[[hint, hint], [{ ...hint, index: -1 }], [{ ...hint, index: 1 }], [{ ...hint, label: ' ' }]]
    .map(dateHints => ({ ...relative, dateHints })),
  { notice, dateHints: [hint] }
]
test.each(invalid.map((input, i) => [i, input] as const))('非法输入 %i 分包和主包均拒绝', async (_, input) => {
  expect(safeParse(aiNoticeInput, input).success).toBe(false)
  const result = await draft(input)
  expect(result.isError).toBe(true)
  expect(result.handoff).toBeUndefined()
  expect(result.structuredContent).toBeUndefined()
})
test('AI-03 版本、身份、时间与引用不能伪造格式或混入私人字段', () => {
  expect(parse(aiNoticePayload, card)).toEqual(card)
  for (const patch of [{ schemaVersion: 2 }, { actorId: 'x' }, { draftRef: '' }, { createdAt: '2026-02-30T06:00:00Z' },
    { createdAt: '2026-12-29T14:00:00+08:00' }, { dateHints: [{ index: 7, label: '今天' }] }])
    expect(safeParse(aiNoticePayload, { ...card, ...patch }).success).toBe(false)
})
