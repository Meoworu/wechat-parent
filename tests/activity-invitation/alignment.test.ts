import { expect, test } from 'vitest'
import { align, linesOf } from '../../packages/contracts/src/change'
test('同名重排按行键，父子键不混用，删除新增和私人项不串行', () => {
  const rows = ['a', 'b'].map((itemId) => ({
    itemId,
    kind: 'meeting' as const,
    title: '集合',
    date: '2027-01-02',
    time: '08:00'
  }))
  const a = linesOf('徒步', rows)
  expect(align(a, linesOf('徒步', [rows[1], rows[0]]))).toEqual([])
  const changes = align(
    a,
    linesOf('徒步', [
      { ...rows[1], time: '07:50' },
      { ...rows[0], itemId: 'c' }
    ])
  )
  expect(changes.map((d) => d.key).sort()).toEqual(['group_a', 'group_b', 'group_c'])
  expect(align([{ ...a[0], role: 'check' }], [a[0]])).toHaveLength(2)
})
