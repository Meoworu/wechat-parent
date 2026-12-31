import { createSchedule, spring } from '../../apps/miniprogram/src/services/mock/schedule'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { Store } from '../../apps/miniprogram/src/services/mock/store'
import { groupedSpring } from '../../apps/miniprogram/src/services/mock/scenes'
import { inviteDigest } from '../../packages/contracts/src'
import { digest } from '../../cloudfunctions/family/handoff/links'

// 甲在 A 家，乙、丁在 B 家，丙在 C 家。旧档不写首次提示，妈妈的回执已完成。
export function household(legacy = false) {
  const data = groupedSpring(spring())
  const receipt = data.tasks.find((t) => t.familyId === 'A' && t.taskId === 'a')!
  Object.assign(receipt, { done: true, responsibleCaregiverId: 'mom' })
  let time = Date.parse('2026-12-29T09:00:00+08:00')
  const ref = 'a'.repeat(48)
  if (legacy) {
    delete (data as { identityPrompt?: unknown }).identityPrompt
    data.rosters.A.caregivers.push(
      { ...data.rosters.A.caregivers[0], caregiverId: 'uncle1', label: '舅舅' },
      { ...data.rosters.A.caregivers[0], caregiverId: 'uncle2', label: '舅舅' }
    )
    data.invitations = [
      {
        inviteId: 'old',
        familyId: 'A',
        caregiverId: 'mom',
        refDigest: inviteDigest(digest, ref),
        version: 1,
        state: 'pending',
        expiresAt: time + 86400000,
        updatedAt: new Date(time).toISOString()
      }
    ]
  }
  const store = new Store(data)
  function user(actor: Runtime['actor']) {
    const rt = new Runtime()
    rt.actor = actor
    rt.now = () => new Date(time)
    return { rt, bus: createSchedule(rt, [], undefined, undefined, store) }
  }
  return {
    store,
    ref,
    user,
    advance: (ms: number) => (time += ms),
    a: user('mock-owner'),
    b: user('mock-b'),
    c: user('mock-c'),
    d: user('mock-b-member')
  }
}
