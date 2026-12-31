import { rangeKey, type AgentScope, type Mode } from '@orange/contracts'
export interface Rule {
  scope: AgentScope
  policyId: string
  version: number
  mode: Mode
  caregiverId?: string
  validFrom: number
  validUntil?: number
  epoch: number
  scopeEpoch: number
}
export function policy(rules: Rule[], scope: AgentScope, epoch: number, scopeEpoch: number, now: number) {
  const active = rules.filter(
    (p) =>
      p.scope.familyId === scope.familyId &&
      rangeKey(p.scope) === rangeKey(scope) &&
      p.epoch === epoch &&
      p.scopeEpoch === scopeEpoch &&
      p.validFrom <= now &&
      (p.validUntil === undefined || now < p.validUntil)
  )
  const rule = active[0]
  if (
    active.length > 1 ||
    (rule?.mode === 'fixed' && !rule.caregiverId) ||
    (rule?.mode === 'habit' && rule.caregiverId)
  )
    return { conflict: true }
  return { rule, conflict: false }
}
