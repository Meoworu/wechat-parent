import { expect, test, vi } from 'vitest'
import { chatInput, safeParse } from '../../packages/contracts/src'
import { interpret } from '../../cloudfunctions/parse-notice/interpret'
import { message } from '../chat-to-cards/fixtures'
const text = '🍊周三春游早上八点学校东门集合'
const x = message(text)
const evidence = [{ segmentId: '0', start: 2, end: text.length }]
const fact = {
  title: '集合',
  kind: 'meeting',
  date: '2026-12-30',
  time: '08:00',
  place: '学校东门',
  evidence
}
const candidate = { op: 'create', title: '春游', kind: 'home', facts: [fact], hints: [], evidence }
test('只传新片段和参考日，UTF-16 证据还原本地段号', async () => {
  const call = vi.fn(async () => ({ proposals: [candidate] }))
  const out = await interpret(x, call)
  expect(call.mock.calls).toEqual([[{ date: x.date, segments: [{ segmentId: '0', text }] }]])
  expect(out.proposals[0].evidence[0]).toEqual({ ...evidence[0], segmentId: 'local_1' })
})
test.each([
  { time: '09:00' },
  { place: '西门' },
  { date: '2027-12-29' },
  { evidence: [{ ...evidence[0], start: 1 }] },
  { evidence: [{ ...evidence[0], end: 200 }] },
  { action: 'task.create' }
])('拒绝伪造证据或越权 %j', async (patch) => {
  await expect(
    interpret(x, async () => ({ proposals: [{ ...candidate, facts: [{ ...fact, ...patch }] }] }))
  ).rejects.toThrow()
})
test('空消息、指令注入和截断不能生成可执行数据', async () => {
  expect(safeParse(chatInput, message('  ')).success).toBe(false)
  expect(safeParse(chatInput, { ...x, segments: [...x.segments, ...x.segments] }).success).toBe(false)
  for (const raw of [
    '{"proposals":[',
    { proposals: [] },
    { proposals: [{ ...candidate, command: 'help.confirm' }] }
  ])
    await expect(interpret(x, async () => raw)).rejects.toThrow()
})
test('中文更正只含时间', async () => {
  const r = await interpret(message('改成七点五十'), async () => ({
    proposals: [
      {
        op: 'amend',
        evidence: [{ segmentId: '0', start: 0, end: 6 }],
        changes: [{ action: 'set', field: 'time', value: '07:50', rowKind: 'meeting' }]
      }
    ]
  }))
  expect(r.proposals[0]).toMatchObject({ changes: [{ value: '07:50' }] })
})
import { Chat } from '../../apps/miniprogram/src/services/chat/turn'
import { Conversation } from '../../apps/miniprogram/src/services/chat/session'
import { mockChat } from '../../apps/miniprogram/src/services/mock/notice'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { deferred, home, spring, correction } from '../chat-to-cards/fixtures'
test('两段乱序仍更新原卡，重复发送不多调，离开后不落卡', async () => {
  const wait = deferred<void>(),
    rt = new Runtime()
  const adapter = {
    interpret: vi.fn(async (input: typeof x) => {
      if (input.segments[0].text === spring) await wait.promise
      return mockChat(rt, input)
    }),
    status: async () => 'unknown' as const
  }
  const session = new Conversation(home(), () => home())
  const chat = new Chat(
    session,
    adapter,
    () => x.date,
    () => {}
  )
  const one = chat.send(spring),
    two = chat.send(correction)
  await chat.send(spring)
  expect(chat.cards.size).toBe(0)
  wait.resolve()
  await Promise.all([one, two])
  expect(chat.cards.size).toBe(1)
  expect([...chat.cards.values()][0].rows[0].time).toBe('07:50')
  expect(adapter.interpret).toHaveBeenCalledTimes(2)
  const last = chat.send('周三家长会')
  session.close()
  await last
  expect(chat.cards.size).toBe(1)
})

test('仅有一字相同不能作为无关事项的证据', async () => {
  await expect(
    interpret(x, async () => ({
      proposals: [{ ...candidate, facts: [{ ...fact, title: '学校组织购买礼品' }] }]
    }))
  ).rejects.toThrow()
})
