import { expect, test } from 'vitest'
import { anchor, scrollTarget } from '../../apps/miniprogram/src/services/chat/reader'
import { Conversation } from '../../apps/miniprogram/src/services/chat/session'
import { home } from './fixtures'
test('读长卡不抢位置，提示重试、查看改动、回到最新、键盘收缩重新定位', () => {
  const m = { id: 'last', card: 'spring', reply: '请重试', text: '' }
  expect(anchor(m, false)).toBeUndefined()
  expect(anchor(m, true)).toBe('card-spring')
  expect(anchor({ ...m, retry: true }, true)).toBe('msg-last')
  expect(scrollTarget(false, 1200, 300, 560)).toBe(554)
  expect(scrollTarget(true, 1200, 300, 560)).toBe(900)
  expect(scrollTarget(true, 100, 300, 560)).toBe(0)
})
test('删除和新对话使旧的定位、引用和消歧立即失效', () => {
  const s = new Conversation(home(), () => home())
  const turn = s.begin('修改', {}, 'a')
  s.scrollAnchor = 'card-a'
  s.pendingChoice = ['a']
  s.remove('a')
  expect(s.scrollAnchor).toBeUndefined()
  expect(s.accepts(turn)).toBe(false)
  s.close()
  expect(new Conversation(home(), () => home()).pendingChoice).toBeUndefined()
})
test('键盘收起导致滚动位置变小，内容已到底时不盖住查看改动', async () => {
  const { awayFromLatest } = await import('../../apps/miniprogram/src/services/chat/reader')
  expect(awayFromLatest(553.75, 553.75)).toBe(false)
  expect(awayFromLatest(554, 553.75)).toBe(false)
  expect(awayFromLatest(522, 553.75)).toBe(false)
  expect(awayFromLatest(720, 553.75)).toBe(true)
})
