import type { FollowResult, Suggestion, Task, Line } from '@orange/contracts'
import { taskVersions } from '@orange/contracts'
import { eligible, followGaps, period } from '../../../packages/family-agent/src/changes'
import { key } from '../core/cloudbase'
import type { Copy } from '../copies/materialize'
import { digest } from '../handoff/links'
export type FollowUp = {
  id: string
  kind: 'followUp'
  state: 'pending'
  due: number
  familyId: string
  copyId: string
  revision: number
  window: 'eve' | 'morning'
  status: 'running' | 'failed' | 'done'
  lease: string
  until: number
  digest?: string
  pending: {
    actionKey: string
    phase: Suggestion['phase']
    action: 'rain' | 'coat'
    variant: 'raincoat' | 'gear' | 'layer'
  }[]
  conflict?: boolean
}
export function describe(copy: Copy, tasks: Task[], lines: Line[], now: number) {
  const t = tasks.find((t) => t.sourceFacts?.kind === 'meeting' && !t.stopped && !t.done)
  const trip = copy.trip ?? copy.preparation?.trip
  const p = t && period(t, trip, now)
  const result: FollowResult = {
    revision: copy.version,
    targets: lines.flatMap((l) =>
      l.role === 'group' && l.taskId ? [{ taskId: l.taskId, itemId: l.stableLineKey }] : []
    ),
    state: 'outside',
    pending: [],
    gaps: []
  }
  const id = p ? key('followUp', copy.familyId, copy.copyId, String(copy.version), p.window) : ''
  if (p || !t?.sourceFacts?.date || !t.sourceFacts.time) result.gaps = followGaps(tasks)
  function project(record?: FollowUp) {
    if (!record || !p || !t) return result
    const prior = [...(copy.preparation?.decisions ?? []), ...(copy.followDecisions ?? [])]
    const pending = record.pending
      .map(({ variant, ...x }): Suggestion => ({
        ...x,
        state: 'kept',
        title:
          variant === 'layer'
            ? '加一件方便脱下的外套'
            : variant === 'gear'
              ? '备好允许的雨具'
              : '放入轻便雨衣',
        reason: variant === 'layer' ? '气温有变化，核对穿衣' : '可能有雨，核对雨具'
      }))
      .filter((d) => eligible(t, d, prior))
    const token = digest([record.digest, record.lease, taskVersions(tasks)])
    if (record.conflict) result.gaps.find((g) => g.taskId === t.taskId)?.needs.push('conflict')
    return { ...result, window: p.window, state: record.status, pending, digest: token }
  }
  return { id, p, t, trip, project }
}
