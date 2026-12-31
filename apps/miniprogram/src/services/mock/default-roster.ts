import type { Roster } from '@orange/contracts'

export function defaultRoster(familyId: string, count: number): Roster {
  const base = { familyId, version: 1, updatedAt: '2026-12-29T01:00:00Z' }
  return {
    children: ['大宝','二宝'].slice(0,count).map((nickname,i) =>
      ({ ...base, nickname, childId: 'child-' + (i + 1), state: 'active' })),
    caregivers: ['爸爸','妈妈'].map((label,i) =>
      ({ ...base, label, caregiverId: (familyId === 'A' ? '' : familyId + '-') + (i ? 'mom' : 'dad') }))
  }
}
