import { expect, test } from 'vitest'
import { Conversation } from '../../apps/miniprogram/src/services/chat/session'
import { deferred, home } from './fixtures'

test.each([home('a', 'B'), home('b'), home('a', 'A', 2)])(
  '切家、换号、重入后迟到结果失效 %j',
  async (next) => {
    let active = home()
    const c = new Conversation(active, () => active)
    const late = deferred<void>()
    const turn = c.begin('周三集合', { card: 4 }, 'card')
    const work = late.promise.then(() => c.accepts(turn))
    active = next
    late.resolve()
    expect(await work).toBe(false)
  }
)
test('冻结引用、删除、离开及同身份重开', () => {
  const c = new Conversation(home(), () => home())
  const base = { card: 1 }
  const t = c.begin('改时间', base, 'card')
  base.card++
  expect(t.baseEditRev.card).toBe(1)
  expect(c.accepts(t)).toBe(true)
  c.remove('card')
  expect(c.accepts(t)).toBe(false)
  const t2 = c.begin('集合', {})
  c.close()
  expect(c.turns).toHaveLength(0)
  expect(c.accepts(t2)).toBe(false)
  expect(new Conversation(home(), () => home()).accepts(t2)).toBe(false)
})
