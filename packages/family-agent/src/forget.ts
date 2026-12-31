import { CommandError, rangeKey, type AgentScope } from '@orange/contracts'
import type { Controls } from './controls'
import type { Observation } from './observations'

interface Generations extends Controls {
  scopes: Record<string, number>
  retired: string[]
}
type Target =
  { kind: 'scope'; scope: AgentScope } | { kind: 'family' } | { kind: 'caregiver' | 'child'; id: string }
export function pause(current: Generations, learningPaused: boolean) {
  return { ...current, learningPaused, revision: current.revision + 1 }
}
export function accepts(
  current: Generations,
  event: Pick<Observation, 'familyId' | 'epoch' | 'scopeEpoch' | 'scope' | 'caregiverId'>
) {
  return (
    !current.learningPaused &&
    current.familyId === event.familyId &&
    event.scope.familyId === current.familyId &&
    current.epoch === event.epoch &&
    (current.scopes[rangeKey(event.scope)] ?? 1) === event.scopeEpoch &&
    !current.retired.includes('child:' + event.scope.childId) &&
    !current.retired.includes('caregiver:' + event.caregiverId)
  )
}
export function forget(current: Generations, target: Target, now: number) {
  const next = { ...current, revision: current.revision + 1 }
  let scopeRef = current.familyId,
    cutoffEpoch = current.epoch
  if (target.kind === 'family') {
    next.epoch++
    next.scopes = {}
    next.autoEnabled = false
  } else if (target.kind === 'scope') {
    if (target.scope.familyId !== current.familyId) throw new CommandError('FORBIDDEN')
    scopeRef = rangeKey(target.scope)
    cutoffEpoch = current.scopes[scopeRef] ?? 1
    next.scopes = { ...current.scopes, [scopeRef]: cutoffEpoch + 1 }
  } else {
    scopeRef = target.kind + ':' + target.id
    next.retired = [...current.retired, scopeRef]
  }
  const job = {
    familyId: current.familyId,
    jobId: current.familyId + '-' + next.revision,
    scopeRef,
    cutoffEpoch,
    familyEpoch: current.epoch,
    kind: target.kind,
    cursor: null,
    attempts: 0,
    nextRunAt: now
  }
  return { next, job }
}
