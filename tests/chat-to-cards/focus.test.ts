import { expect, test } from 'vitest'
import cases from '../../specs/005-chat-to-cards/contracts/cases.json'
import { Chat } from '../../apps/miniprogram/src/services/chat/turn'
import { Conversation } from '../../apps/miniprogram/src/services/chat/session'
import { editRow } from '../../apps/miniprogram/src/services/chat/card'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { mockChat } from '../../apps/miniprogram/src/services/mock/notice'
import { deferred, home } from './fixtures'

function room(wait?: Promise<void>) {
  const rt = new Runtime()
  return new Chat(
    new Conversation(home(), () => home()),
    {
      interpret: async (x) => {
        if (wait && x.segments[0].text.includes('改')) await wait
        return mockChat(rt, x)
      },
      status: async () => 'unknown'
    },
    () => cases.referenceDate,
    () => {}
  )
}
test.each(cases.ambiguous)('$id $text 先选择，不能靠最近一张猜测', async ({ cards, text }) => {
  const chat = room()
  for (const title of cards) {
    chat.manual()
    const c = chat.cards.get(chat.session.focusCardId!)!
    chat.update(editRow({ ...c, title }, { itemId: 'main', scope: 'home', title, kind: 'item' }))
  }
  const before = structuredClone([...chat.cards.values()])
  const m = await chat.send(text)
  expect(m.turn?.state).toBe('needsChoice')
  expect(chat.session.pendingChoice).toEqual([...chat.cards.keys()])
  expect([...chat.cards.values()]).toEqual(before)
})
const pair = ['明天买文具', '周六约朋友去香山徒步']
test.each([pair.join('，'), pair.slice().reverse().join('，')])(
  '正反分卡、去重、选择与连续引用 %s',
  async (text) => {
    const chat = room()
    await chat.send(text)
    await chat.send(text)
    expect(chat.cards.size).toBe(2)
    const [trip, buy] = [...chat.cards.values()].sort((a, b) => a.kind.localeCompare(b.kind))
    expect([trip.kind, buy.kind]).toEqual(['activity', 'home'])
    const choice = await chat.send('改成周日')
    expect(chat.cards.get(buy.cardId)).toBe(buy)
    chat.choose(choice, trip.cardId)
    expect(chat.cards.get(trip.cardId)?.rows[0].date).toBe('2027-01-03')
    await chat.send('徒步改到上午十点')
    await chat.send('提前半小时', undefined, trip.cardId)
    expect(chat.cards.get(trip.cardId)?.rows[0].time).toBe('09:30')
    expect(chat.cards.get(buy.cardId)).toBe(buy)
    await chat.send('改成周日', undefined, buy.cardId)
    expect(chat.cards.get(buy.cardId)?.rows[0].date).toBe('2027-01-03')
  }
)
test('同名按孩子、日期区分，不把目标日当筛选条件', async () => {
  const chat = room()
  await chat.send('大宝周三游泳，二宝周四游泳')
  await chat.send('二宝游泳改到周五')
  await chat.send('周三的游泳改到明天')
  expect([...chat.cards.values()].map((c) => c.rows[0].date)).toEqual(['2026-12-29', '2027-01-01'])
})
test('仅提问、表情不建卡，已保存仅列差异，类型转换不继承凭据', async () => {
  const chat = room()
  expect(() => chat.send('🍊')).toThrow()
  await chat.send('有几人参加？')
  expect(chat.cards.size).toBe(0)
  await chat.send('周六早上九点去徒步')
  const c = [...chat.cards.values()][0]
  chat.changeKind(c.cardId, 'activity')
  const draft = chat.cards.get(c.cardId)!
  expect(draft.typeOrigin).toBe('user')
  expect(draft.rows[0].scope).toBe('home')
  chat.update({ ...draft, locked: true, bindings: { sourceId: 's', revision: 3, copyId: 'c' } })
  await chat.send('改成十点')
  const saved = chat.cards.get(c.cardId)!
  expect(saved.rows[0].time).toBe('09:00')
  expect(saved.proposal).toMatchObject({
    expectedVersion: 3,
    scope: 'home',
    changes: [{ before: '09:00', after: '10:00' }]
  })
  chat.changeKind(c.cardId, 'list')
  expect([...chat.cards.values()][1]).toMatchObject({ bindings: {}, kind: 'list', rows: [{ scope: 'home' }] })
})
test('删除引用后迟到不转移，手改保留并列差异', async () => {
  const gate = deferred<void>(),
    chat = room(gate.promise)
  await chat.send(pair.join('，'))
  const [a, b] = [...chat.cards.values()]
  const first = chat.send('改成周日', undefined, a.cardId)
  const second = chat.send('改成周日', undefined, b.cardId)
  chat.remove(a.cardId)
  chat.update(editRow(b, { ...b.rows[0], date: '2027-01-06' }))
  gate.resolve()
  await Promise.all([first, second])
  expect(chat.cards.size).toBe(1)
  expect(chat.cards.get(b.cardId)).toMatchObject({
    rows: [{ date: '2027-01-06' }],
    proposal: { changes: [{ after: '2027-01-03' }] }
  })
})
test('邀请缺项只定位草稿，不影响独立保存', async () => {
  const { missingFor } = await import('../../apps/miniprogram/src/services/chat/merge')
  const chat = room()
  await chat.send(pair.join('，'))
  const [buy, trip] = [...chat.cards.values()]
  expect(missingFor(trip)).toEqual(['时间', '地点'])
  const { ChatSave } = await import('../../apps/miniprogram/src/services/chat/save')
  const { createSchedule } = await import('../../apps/miniprogram/src/services/mock/schedule')
  const rt = new Runtime(),
    bus = createSchedule(rt, [])
  const save = new ChatSave(bus, rt.session(), () => true)
  await save.submit(buy)
  expect(save.ready).toBe(true)
  const schedule = await bus.call('schedule.list', { familyId: 'A' })
  expect('groups' in schedule && schedule.groups.flatMap((g) => g.tasks.map((t) => t.title))).toEqual([
    '买文具'
  ])
  expect(chat.cards.get(trip.cardId)).toBe(trip)
  expect(trip.bindings).toEqual({})
})
test('补地点与时间、明确角色，不能把目标准备日当作筛选条件', async () => {
  const chat = room()
  await chat.send(pair.join('，'))
  const [buy, trip] = [...chat.cards.values()]
  await chat.send('集合时间改为上午九点')
  expect(chat.cards.get(trip.cardId)?.rows[0].time).toBe('09:00')
  await chat.send('东门，改十点', undefined, trip.cardId)
  expect(chat.cards.get(trip.cardId)?.rows[0]).toMatchObject({ place: '东门', time: '10:00' })
  expect(chat.cards.get(buy.cardId)).toBe(buy)
})
test('单独新发代接有日期的帮忙卡，不把新请求改进家庭待办', async () => {
  const chat = room()
  await chat.send('明天买文具')
  await chat.send('明天下午四点半谁能帮我接一下大宝？')
  expect([...chat.cards.values()]).toMatchObject([
    { kind: 'home' },
    { kind: 'help', rows: [{ time: '16:30' }] }
  ])
})
test('已保存的卡切换用途只供核对，不能再创建同一份日程', async () => {
  const chat = room()
  await chat.send('明天买文具')
  const [c] = [...chat.cards.values()]
  chat.update({ ...c, locked: true, bindings: { sourceId: 's', copyId: 'c', revision: 1 } })
  chat.changeKind(c.cardId, 'activity')
  const draft = [...chat.cards.values()][1]
  const { buttons } = await import('../../apps/miniprogram/src/services/chat/actions')
  expect(buttons(draft, 'idle')[0].label).toBe('查看原日程')
  expect(draft.bindings).toEqual({})
})
test('多卡连续收到同一字段的两次更正，按发送顺序应用，不能倒退', async () => {
  const chat = room()
  await chat.send(pair.join('，'))
  const trip = [...chat.cards.values()][1]
  await Promise.all([chat.send('徒步改到上午九点'), chat.send('徒步改到上午十点')])
  expect(chat.cards.get(trip.cardId)?.rows[0].time).toBe('10:00')
})
test('按日期移动集合只移动子项，不移动同日独立购物', async () => {
  const { amend } = await import('../../apps/miniprogram/src/services/chat/card')
  const chat = room()
  await chat.send('周三春游，上午八点学校东门集合，带水壶')
  const [c] = [...chat.cards.values()]
  const card = { ...c, rows: [...c.rows, { ...c.rows[1], itemId: 'other', title: '买胶水' }] }
  const next = amend(
    card,
    {
      op: 'amend',
      evidence: [],
      changes: [{ field: 'date', rowKind: 'meeting', action: 'set', value: '2027-01-01' }]
    },
    card.editRev
  )
  expect(next.rows.map((r) => r.date)).toEqual(['2027-01-01', '2027-01-01', '2026-12-30'])
})

test('模拟会话按纯文本识别四类新建意图，首次只出一张卡', async () => {
  for (const { text, expected } of cases.intents) {
    const chat = room()
    await chat.send(text)
    expect
      .soft(
        [...chat.cards.values()].map((c) => c.kind),
        text
      )
      .toEqual([expected])
  }
})

test('春游代接保留真正要交接的事情', async () => {
  const chat = room()
  await chat.send('春游那天我去不了，想请人替我接孩子。')
  const [card] = chat.cards.values()
  expect(card.rows[0].title).toContain('接孩子')
})

test('公告按日期截止，保留周五前且不把群内统计说明拼到待办', async () => {
  const chat = room()
  await chat.send('群公告，周五前交报名表，不在群里统计人数。')
  const [card] = chat.cards.values()
  expect(card.rows[0]).toMatchObject({ kind: 'deadline', title: '周五前交报名表', date: '2027-01-01' })
  expect(card.rows[0].time).toBeUndefined()
})

test('截止日期不能误用发布公告的时间', async () => {
  const chat = room()
  await chat.send('周二上午八点的群公告，周五前交报名表。')
  const [card] = chat.cards.values()
  expect(card.rows[0].date).toBe('2027-01-01')
  expect(card.rows[0].time).toBeUndefined()
})
