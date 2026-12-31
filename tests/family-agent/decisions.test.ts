import { test, expect } from 'vitest'
import { clock, fixtures } from '../../packages/family-agent/src/fixtures'
import { decide, type Request } from '../../packages/family-agent/src/decide'
import { controls } from '../../packages/family-agent/src/controls'
import { observe } from '../../packages/family-agent/src/observations'
import { interval, scopeFor } from '../../packages/family-agent/src/scope'
import type { Kind, Mode } from '../../packages/contracts/src'

function request(x: (typeof fixtures)[number]['input']): Request {
  const { family: familyId, child: childId, scheduledAt, mode, epoch, taskKind } = x
  const at = Date.parse(scheduledAt ?? '')
  const task = {
    familyId,
    childId,
    taskKind: taskKind as Kind,
    scheduledAt: at,
    responsibleCaregiverId: x.current,
    manualLock: x.manualLock,
    handoffId: x.handoffPending ? 'active' : undefined
  }
  const scope = scopeFor(task, [childId])!
  const observations: Request['observations'] = []
  for (const [i, caregiverId] of [
    ...x.confirmed,
    ...(x.automatic ?? []),
    ...(x.lastSelected ? [x.lastSelected] : [])
  ].entries()) {
    const home = x.evidenceFamily ?? familyId
    const next = observe(observations, {
      familyId: home,
      scope: { ...scope, familyId: home, childId: x.evidenceChild ?? childId },
      caregiverId,
      taskId: String(i),
      observedAt: clock.now - (x.evidenceAgeDays ?? 0) * 86400000 - 20 + i,
      source: x.automatic ? 'automatic' : x.lastSelected ? 'select' : 'confirm',
      epoch: x.evidenceEpoch ?? epoch,
      scopeEpoch: 1,
      assignmentVersion: 1
    })
    observations.splice(0, observations.length, ...next)
  }
  return {
    task,
    now: clock.now,
    children: [childId],
    caregivers: ['dad', 'grandma'],
    observations,
    scopeEpoch: 1,
    controls: { ...controls(familyId), autoEnabled: mode !== 'suggest', epoch },
    policies: scope
      ? [
          {
            scope,
            policyId: 'p',
            version: 1,
            mode: mode as Mode,
            caregiverId: x.fixed,
            epoch,
            scopeEpoch: 1,
            validFrom: clock.now
          }
        ]
      : [],
    unavailable: (x.unavailable ?? []).map((caregiverId) => ({
      familyId,
      caregiverId,
      startAt: at,
      endAt: at + 1,
      version: 1
    })),
    busy: (x.busy ?? []).map((caregiverId) => ({ familyId, caregiverId, interval: interval(at) }))
  }
}
test.each(fixtures)('$id', ({ input, expected }) => {
  const result = decide(request(input))
  expect({
    decision: result.decision,
    person: result.responsibleCaregiverId ?? result.plannedCaregiverId ?? null
  }).toEqual(expected)
  if (input.taskKind === 'pickup' && result.decision !== 'keep')
    expect(result.responsibleCaregiverId).toBeUndefined()
})
test('同级冲突、到期、全家停用和移除均不自动分工', () => {
  const args = request(fixtures.find((c) => c.id === 'fixed-clothing')!.input)
  const p = args.policies[0]
  expect(decide({ ...args, policies: [p, { ...p, policyId: 'q', caregiverId: 'grandma' }] }).decision).toBe('none')
  expect(decide({ ...args, policies: [{ ...p, validUntil: clock.now }] }).decision).toBe('none')
  expect(decide({ ...args, caregivers: [] }).decision).toBe('none')
  expect(decide({ ...args, controls: { ...args.controls, autoEnabled: false } }).decision).toBe('suggest')
  expect(decide({ ...args, task: { ...args.task, done: true } }).decision).toBe('keep')
})
