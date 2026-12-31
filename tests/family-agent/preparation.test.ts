import { expect, test } from 'vitest'
import { prepare } from '../../packages/family-agent/src/preparation'
const sample = (title: string, ...items: string[]) => ({
  title,
  items: items.map((title) => ({ title, kind: 'item' as const, date: '2026-12-30' }))
})
test.each([
  ['春游', 'bag', 'water'],
  ['游泳课', 'goggles', 'dry'],
  ['家长会', 'questions', 'care'],
  ['运动会', 'shoes', 'change'],
  ['考试', 'study', 'stationery']
])('%s 根据场景补充', (title, ...expected) => {
  const rows = prepare(sample(title, title)).decisions
  expect(rows.map((r) => r.action)).toEqual(expect.arrayContaining(expected))
  expect(new Set(rows.map((d) => d.actionKey)).size).toBe(rows.length)
})
test('跨场景按线索组合，排除学校提供、禁带和重复，线上回执不出行', () => {
  const wet = prepare(sample('湿地观鸟', '早上集合', '学校提供望远镜', '禁止带伞')).decisions
  expect(wet.map((d) => d.action)).toContain('water')
  expect(JSON.stringify(wet)).not.toMatch(/望远镜|伞|证件/)
  expect(prepare(sample('春游回执', '只需线上提交回执')).decisions).toEqual([])
  expect(prepare(sample('观鸟心得', '线上提交')).decisions).toEqual([])
  expect(
    prepare(sample('游泳课', '自带泳镜', '场馆提供浴巾和泳衣'))
      .decisions.map((d) => d.action)
      .filter((a) => ['goggles', 'towel', 'swimsuit'].includes(a))
  ).toEqual([])
  expect(
    prepare(sample('自然实验', '制作标本'), [
      { kind: 'messy', index: 0 },
      { kind: 'fragile', index: 0 }
    ]).decisions.map((r) => r.action)
  ).toEqual(expect.arrayContaining(['protect', 'clean']))
})
test('偏好按孩子、场景与动作替换，明确约束优先', () => {
  const prefs = [{ scene: 'outing' as const, childId: 'a', action: 'water' as const, title: '给保温壶装水' }]
  const see = (child: string, item: string) =>
    prepare(sample('春游', item), [], child, prefs).decisions.map((r) => r.title)
  expect(see('a', '带水壶')).toContain('给保温壶装水')
  expect(see('b', '带水壶')).not.toContain('给保温壶装水')
  expect(see('a', '学校提供饮用水')).not.toContain('给保温壶装水')
  expect(see('a', '不要带保温壶')).not.toContain('给保温壶装水')
})
