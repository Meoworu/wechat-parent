import { expect, test } from 'vitest'
import { headerLayout } from '../../apps/miniprogram/src/components/header-layout'

test('标题与微信胶囊中心对齐，给两侧操作留出空间', () => {
  const layout = headerLayout(390, 47, { top: 53, height: 32, left: 296 })
  expect(layout.top + layout.height / 2).toBe(69)
  expect(layout.height).toBeGreaterThanOrEqual(44)
  expect(390 - layout.inset).toBeLessThan(296)
})

test('窄屏避开胶囊，缺少有效测量时仍能返回', () => {
  const narrow = headerLayout(320, 20, { top: 24, height: 32, left: 225 })
  expect(narrow.height).toBeGreaterThanOrEqual(44)
  expect(320 - 2 * narrow.inset).toBeGreaterThanOrEqual(5 * 20)
  expect(headerLayout(375, 44, { top: 0, height: 0, left: 0 })).toEqual(headerLayout(375, 44))
})
import { readFileSync } from 'node:fs'
test('窄屏放大字体仍保留品牌插画，标题可以折行', () => {
  const css = readFileSync('apps/miniprogram/src/app.scss', 'utf8')
  expect(css.match(/\.orange\s*\{[^}]*display:\s*none/)).toBeNull()
})

test('小橘子横幅只用固定标题，孩子、家庭和清单名称另行展示', () => {
  const page = (name: string) => readFileSync('apps/miniprogram/src/pages/' + name + '.tsx', 'utf8')
  expect(page('home/index')).toMatch(/className="home-title"[^>]*>\s*我家待办\s*<\/View>/)
  for (const [name, heading] of [
    ['family/index', '我的家庭'],
    ['family/invitation', '邀请家人'],
    ['invite/index', '加入家庭'],
    ['class/view', '老师的通知'],
    ['preview/index', '班级清单']
  ]) {
    expect(page(name), name).toContain('headline="' + heading + '"')
  }
})
