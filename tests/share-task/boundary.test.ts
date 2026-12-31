import { expect, test } from 'vitest'
import { helpInputs, safeParse } from '../../packages/contracts/src'
import { helpPath } from '../../apps/miniprogram/src/pages/help/routes'

test('卡片入口只携带随机引用，身份与角色不由调用者指定', () => {
  const ref = 'ab'.repeat(24)
  expect(helpPath(ref)).toBe('/pages/help/index?ref=' + ref)
  expect(() => helpPath(ref + '&taskId=private')).toThrow()
  for (const key of ['familyId', 'actorId', 'role', 'verified', 'grant']) {
    expect(safeParse(helpInputs['help.open'], { ref, [key]: 'x' }).success).toBe(false)
  }
  expect(
    safeParse(helpInputs['help.complete'], { ref, expectedVersion: 1, operationId: 'x', taskId: 'other' })
      .success
  ).toBe(false)
})

test('模拟切换仅由本机家长主动开启，原链接不能代入指定帮手', async () => {
  const { simulation } = await import('../../apps/miniprogram/src/services/mock/simulation')
  const entry = simulation()
  const ref = 'ab'.repeat(24)
  expect(entry.consume(ref)).toBe(false)
  entry.start(ref)
  expect(entry.consume('other')).toBe(false)
  entry.start(ref)
  expect(entry.consume(ref)).toBe(true)
  expect(entry.consume(ref)).toBe(false)
})

test('任务相关选择项复用箭头，说明入口使用圆圈 i', async () => {
  const { readFileSync } = await import('node:fs')
  const view = (file: string) => readFileSync('apps/miniprogram/src/' + file + '.tsx', 'utf8')
  for (const name of [
    'components/Assignment',
    'components/AgentHint',
    'components/HomePlans',
    'pages/family/index',
    'pages/family/memory',
    'pages/class/view',
    'pages/help/preview',
    'pages/help/open'
  ])
    expect(view(name)).not.toContain('〉')
  expect(view('components/AgentHint')).toContain('info-link')
})
