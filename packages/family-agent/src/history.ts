import { rangeKey, type AgentScope } from '@orange/contracts'
import type { Observation } from './observations'

export function history(rows: Observation[], scope: AgentScope, epoch: number, scopeEpoch: number, now: number) {
  const recent = rows
    .filter(
      (r) =>
        r.familyId === scope.familyId &&
        r.scope.familyId === scope.familyId &&
        r.epoch === epoch &&
        r.scopeEpoch === scopeEpoch &&
        rangeKey(r.scope) === rangeKey(scope) &&
        r.observedAt <= now &&
        now < r.expiresAt
    )
    .sort((a, b) => b.observedAt - a.observedAt || a.taskId.localeCompare(b.taskId))
  const seen = new Set<string>()
  const unique = recent.filter((r) => !seen.has(r.taskId) && seen.add(r.taskId))
  const confirmed = unique.filter((r) => r.state === 'confirmed').slice(0, 3)
  const streak = confirmed.length === 3 && confirmed.every((r) => r.caregiverId === confirmed[0].caregiverId)
  return {
    latest: streak ? confirmed[0].caregiverId : unique[0]?.caregiverId,
    streak,
    confirmedCount: confirmed.length
  }
}
