import { createContext } from 'react'
import type { Session } from '@orange/contracts'

export const SessionContext = createContext<{
  directory?: import('@orange/contracts').FamilySummary[]
  refreshDirectory?: () => void
  session?: Session
  error: boolean
  reload: () => void
}>({ error: false, reload() {} })

export function scopeKey(s: Session) {
  return JSON.stringify([s.actorId, s.familyId, s.membershipGeneration])
}
export function pageScope(s: Session) {
  const key = scopeKey(s)
  let active = true
  return {
    current: (next?: Session) => active && !!next && key === scopeKey(next),
    close: () => {
      active = false
    }
  }
}
// 编辑时只查身份，不用刷新结果重建表单。离开页面后到达的拒绝不影响下一户。
export async function checkMembership(
  bus: import('@orange/contracts').Bus,
  familyId: string,
  current: () => boolean,
  revoke: () => void
) {
  try {
    await bus.call('family.identity', { familyId })
  } catch (error) {
    if ((error as { code?: string })?.code === 'FORBIDDEN' && current()) revoke()
  }
}
