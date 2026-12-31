import { expect, test } from 'vitest'
import { cases } from './fixtures'
import { invitationCard, partyCount } from '../../apps/miniprogram/src/services/activity/share'
test('只转发有效公开卡，分享卡无地点说明、姓名和截图，同行只计一次', () => {
  const card = invitationCard(cases.activity, 'a'.repeat(48), 'open')
  expect(JSON.stringify(card)).not.toMatch(/小林|东门|零食|截图|送达/)
  expect(invitationCard(cases.activity, 'x', 'closed').path).toBe('/pages/home/index')
  expect(partyCount(['me', 'me', 'dad'], ['c1', 'c1'], 1, 1)).toEqual({ adults: 3, children: 2 })
})
