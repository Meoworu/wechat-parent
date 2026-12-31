import { transport, type AgentScope } from '@orange/contracts'

interface Evidence {
  familyId: string
  taskId: string
  scope: AgentScope
  caregiverId: string
  observedAt: number
  epoch: number
  scopeEpoch: number
  assignmentVersion: number
}
export type Observation = Evidence & {
  expiresAt: number
  state: 'selected' | 'confirmed'
  source: 'select' | 'confirm' | 'manual'
}
type Event = Evidence & {
  source: Observation['source'] | 'temporary' | 'undo' | 'automatic' | 'reject' | 'checkin' | 'ignored'
}
export const lifetime = 30 * 86400000
export function observe(rows: Observation[], event: Event, paused = false): Observation[] {
  const { familyId, taskId, source, scope, assignmentVersion } = event
  const old = rows.find((r) => r.familyId === familyId && r.taskId === taskId)
  if (
    scope.familyId !== familyId ||
    (old && old.assignmentVersion >= assignmentVersion) ||
    source === 'checkin' ||
    source === 'ignored' ||
    source === 'automatic'
  )
    return rows
  const next = rows.filter((r) => r !== old)
  if (paused || source === 'temporary' || source === 'undo' || source === 'reject') return next
  const observedAt = old?.observedAt ?? event.observedAt
  next.push({
    familyId,
    taskId,
    scope,
    source,
    assignmentVersion,
    caregiverId: event.caregiverId,
    epoch: event.epoch,
    scopeEpoch: event.scopeEpoch,
    observedAt,
    expiresAt: observedAt + lifetime,
    state: source === 'select' || (transport(scope.taskKind) && source !== 'confirm') ? 'selected' : 'confirmed'
  })
  return next
}
