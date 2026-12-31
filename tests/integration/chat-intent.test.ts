import { expect, test } from 'vitest'
import { interpret } from '../../cloudfunctions/parse-notice/interpret'
import { message } from '../chat-to-cards/fixtures'

const span = (quote: string) => [{ segmentId: '0', quote }]
const create = (text: string, kind: string, title: string, date?: string) => ({
  op: 'create',
  kind,
  title,
  evidence: span(text),
  hints: [],
  facts: [{ kind: 'item', title, date, evidence: span(text) }]
})
const ask = (text: string, ...proposals: unknown[]) => interpret(message(text), async () => ({ proposals }))
test('同句按证据拆开四种目的，跨年与默认私有', async () => {
  const pieces = ['明天买文具', '这周六约朋友去香山徒步', '老师让各家带水壶', '请人代接孩子']
  const ps = [
    create(pieces[0], 'home', '买文具'),
    create(pieces[1], 'activity', '香山徒步'),
    create(pieces[2], 'list', '带水壶'),
    create(pieces[3], 'help', '代接孩子')
  ]
  const text = pieces.join('，')
  const out = await ask(text, ...ps)
  expect(out.proposals).toMatchObject([
    { kind: 'home' },
    { kind: 'activity', facts: [{ date: '2027-01-02' }] },
    { kind: 'list' },
    { kind: 'help' }
  ])
  await expect(ask(text, ps[0])).rejects.toThrow()
})
test.each(['周末去爬山', '周末去爬山，暂时不约朋友', '不要发群，自己去爬山'])(
  '没有对外意图 %s',
  async (text) => {
    const out = await ask(text, create(text, 'activity', '爬山'))
    expect(out.proposals[0]).toMatchObject({ kind: 'home' })
  }
)
test('禁止、提供和否定不能反转', async () => {
  for (const text of ['禁止带零食', '不需要带零食', '学校已提供零食'])
    await expect(ask(text, create(text, 'list', '带零食'))).rejects.toThrow()
})
test('相对分钟、原日期选择、查询、澄清和无证据', async () => {
  const amend = (text: string, field: string, value: unknown, selector?: string) => ({
    op: 'amend',
    selector,
    evidence: span(text),
    changes: [{ action: 'set', field, value, rowKind: 'meeting' }]
  })
  const text = '徒步提前半小时'
  expect((await ask(text, amend(text, 'minutes', -30, '徒步'))).proposals[0].op).toBe('amend')
  await expect(ask(text, amend(text, 'minutes', 30))).rejects.toThrow()
  const day = '周三的游泳改到明天'
  await ask(day, amend(day, 'date', '2026-12-29', '周三的游泳'))
  const q = '有几人参加？'
  expect((await ask(q, { op: 'query', topic: 'attendance', evidence: span(q) })).proposals[0].op).toBe(
    'query'
  )
  await ask('再加一个', { op: 'clarify', reason: 'ambiguous', evidence: span('再加一个') })
  await expect(ask(q, create(q, 'home', '参加'))).rejects.toThrow()
  await expect(ask(q, { op: 'query', topic: 'attendance', answer: 3, evidence: span(q) })).rejects.toThrow()
})
test('一张卡的宽泛证据不能掩盖第二个事件的截断，纯自用不能借家长会升级', async () => {
  const line = '明天买文具，周六约朋友去香山徒步'
  const p = create(line, 'home', '买文具')
  p.facts[0].evidence = span('明天买文具')
  await expect(ask(line, p)).rejects.toThrow()
  const text = '明天参加家长会'
  expect((await ask(text, create(text, 'list', '家长会'))).proposals[0]).toMatchObject({ kind: 'home' })
})

test('同一段班群要求明确不统计人数，不能变成活动', async () => {
  const text = '老师让各家带水壶不在群里统计人数'
  const result = await ask(text, create(text, 'list', '带水壶'))
  expect(result.proposals[0]).toMatchObject({ kind: 'list' })
})
