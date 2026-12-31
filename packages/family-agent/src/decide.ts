import { transport, type Assignment, type Decision } from '@orange/contracts'
import { history } from './history'
import { policy, type Rule } from './policy'
import { available, type Absence, type Busy } from './availability'
import { interval, scopeFor, type ScheduleInput } from './scope'
import type { Controls } from './controls'
import type { Observation } from './observations'

export interface Request {
  task: ScheduleInput & Assignment & { done?: boolean }
  controls: Controls
  now: number
  scopeEpoch: number
  children: string[]
  caregivers: string[]
  policies: Rule[]
  observations: Observation[]
  unavailable: Absence[]
  busy: Busy[]
}

export function decide(r: Request): Decision {
  const { task, controls: c, scopeEpoch, now } = r
  const { familyId, scheduledAt, endAt, responsibleCaregiverId, plannedCaregiverId } = task
  const ride = transport(task.taskKind)
  const empty: Decision = {
    decision: 'none',
    reason: 'NEEDS_REVIEW',
    confirmedCount: 0,
    requiresHandoverConfirmation: ride && !responsibleCaregiverId
  }
  if (familyId !== c.familyId) return empty
  const window = scheduledAt === undefined ? undefined : interval(scheduledAt, endAt)
  const free = (caregiverId: string) =>
    available({ familyId, caregiverId }, r.caregivers, window, r.unavailable, r.busy)
  const current = responsibleCaregiverId ?? plannedCaregiverId
  if (
    task.done ||
    current ||
    task.manualLock ||
    task.handoffId ||
    task.temporary ||
    task.assignmentState === 'replan' ||
    task.assignmentState === 'confirmed'
  )
    return {
      ...empty,
      decision: 'keep',
      plannedCaregiverId,
      responsibleCaregiverId,
      reason: task.handoffId ? 'HANDOFF_ACTIVE' : current && window && !free(current) ? 'UNAVAILABLE' : 'MANUAL_LOCK'
    }
  const scope = scopeFor(task, r.children, c.timezone)
  if (!scope || (window && !(window[0] < window[1]))) return empty
  const { rule, conflict } = policy(r.policies, scope, c.epoch, scopeEpoch, now)
  if (conflict) return empty
  const { latest, streak, confirmedCount } = history(r.observations, scope, c.epoch, scopeEpoch, now)
  const candidate = rule?.caregiverId ?? latest
  if (!candidate) return { ...empty, reason: 'NO_EVIDENCE' }
  if (!free(candidate)) return { ...empty, reason: 'UNAVAILABLE' }
  const auto = c.autoEnabled && (rule?.mode === 'fixed' || (rule?.mode === 'habit' && streak))
  return {
    ...empty,
    decision: auto ? (ride ? 'propose' : 'assign') : 'suggest',
    plannedCaregiverId: candidate,
    responsibleCaregiverId: auto && !ride ? candidate : undefined,
    confirmedCount,
    reason: rule?.caregiverId ? 'EXPLICIT_POLICY' : streak ? 'RECENT_THREE' : 'LAST_SELECTED'
  }
}
