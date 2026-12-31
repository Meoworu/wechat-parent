import { expect, test } from 'vitest'

export function checkCases(rows: { id: string, input: object, expect: object }[], count: number) {
  test('契约样例数量与编号唯一', () => {
    expect(rows).toHaveLength(count)
    expect(new Set(rows.map(row => row.id)).size).toBe(count)
  })
  test.each(rows)('样例结构 $id', row => {
    expect(row.id).toBeTruthy()
    expect(row.input).toBeTypeOf('object')
    expect(Object.keys(row.expect).length).toBeGreaterThan(0)
  })
}
