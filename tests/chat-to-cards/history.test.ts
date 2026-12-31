import { test, expect } from 'vitest'
import { home } from './fixtures'
import { History, lifetime } from '../../apps/miniprogram/src/services/chat/history'
import { createCard, editRow } from '../../apps/miniprogram/src/services/chat/card'
import { restore } from '../../apps/miniprogram/src/services/chat/restore'
import type { Bus } from '../../packages/contracts/src'

function setup() {
  let data = '',
    now = 999999999999,
    full = false
  const h = new History(
    {
      read: () => data,
      write: (v) => {
        if (full) throw Error()
        data = v
      }
    },
    () => now
  )
  const c = editRow(createCard('c'), { itemId: 'a', scope: 'home', kind: 'item', title: '水壶' })
  return { h, c, data: () => data, advance: (by: number) => (now += by), fill: () => (full = true) }
}
test('同家不同人、同人两家、代次改变后重入', () => {
  const { h, c } = setup()
  expect(h.put(home(), c, h.token(c.cardId))).toBe(true)
  expect(h.list(home('b'))).toHaveLength(0)
  expect(h.list(home('a', 'B'))).toHaveLength(0)
  expect(h.list(home())).toHaveLength(1)
  expect(h.list(home('a', 'A', 2))).toHaveLength(0)
  expect(h.list(home())).toHaveLength(0)
})
test('单卡独立过期，回拨隐藏，校时后清扫，删除和迟到不能复活', () => {
  const { h, c, advance } = setup()
  const token = h.token(c.cardId)
  h.put(home(), c, token)
  advance(-3600000)
  expect(h.list(home())).toHaveLength(0)
  advance(3600000 + lifetime - 1)
  expect(h.list(home())).toHaveLength(1)
  advance(1)
  expect(h.list(home())).toHaveLength(0)
  expect(h.put(home(), c, token)).toBe(false)
  const b = { ...c, cardId: 'b' }
  const id = h.token('b')
  h.put(home(), b, id)
  expect(h.remove(home(), 'b')).toBe(true)
  expect(h.put(home(), b, id)).toBe(false)
  expect(h.list(home())).toHaveLength(0)
})
test('只保留结构化草稿，保存后只留引用，空间不足可感知', () => {
  const { h, c, data, fill } = setup()
  const input = {
    ...c,
    text: '机密',
    audio: '机密',
    childNames: { x: '机密' },
    bindings: { shareRef: '机密', copyVersion: 1 },
    rows: c.rows.map((r) => ({ ...r, picture: '机密' }))
  }
  const token = h.token(c.cardId)
  h.put(home(), input, token)
  expect(data()).not.toContain('机密')
  expect(h.list(home())[0].draft?.rows[0].title).toBe('水壶')
  h.put(home(), { ...input, bindings: { copyId: 'copy' } }, token)
  expect(data()).not.toContain('水壶')
  fill()
  expect(h.put(home(), c, token)).toBe(false)
})
test('重开先验会话，业务失权无回显，查证后继续手填', async () => {
  const { h, c } = setup()
  h.put(home(), c, h.token(c.cardId))
  const row = h.list(home())[0]
  let session = home('b')
  const bus = {
    call: async (action: string) => {
      if (action === 'session.open') return session
      throw Error()
    }
  } as Bus
  await expect(restore(bus, home(), row, () => true)).rejects.toThrow()
  session = home()
  expect((await restore(bus, home(), row, () => true)).rows[0].title).toBe('水壶')
  await expect(
    restore(bus, home(), { ...row, bindings: { copyId: 'invalid' } }, () => true)
  ).rejects.toThrow()
})
