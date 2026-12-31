import { preferences } from './preparation'
import {
  requireVersion,
  type AgentDraft,
  type Handlers,
  type Task,
  type Range,
  type AgentScope
} from '@orange/contracts'
import { decide } from '@orange/family-agent'
import { member, type Home, type Context } from '../core/cloudbase'
import { find } from '../tasks/commands'
import { candidates, generation, schedule, snapshot, type Snapshot } from './repository'

const range = ({ familyId, ...s }: AgentScope): Range => s
export function decision(h: Home, t: Task | AgentDraft, data: Snapshot, now: number) {
  const { input, scope } = schedule(h, t)
  const result = decide({
    ...candidates(h, data, now),
    task: input,
    scopeEpoch: scope ? generation(h, scope) : 1,
    busy: data.busy.filter((b) => !('taskId' in t) || t.taskId !== b.taskId)
  })
  return { ...result, scope: scope && range(scope) }
}
export function historyCommands(ctx: Context): Partial<Handlers> {
  return {
    'assignment.preview': async (x) => {
      const data = await snapshot(ctx, x.familyId)
      return ctx.db.run(async (tx) => {
        const h = await ctx.access(tx, x.familyId)
        requireVersion(h.agentRevision, data.revision)
        const t = 'taskId' in x ? (await find(tx, h, x.taskId)).task : x.draft
        const result = decision(h, t, data, ctx.now())
        const person =
          result.decision !== 'keep'
            ? h.roster.caregivers.find((c) => c.caregiverId === result.plannedCaregiverId)
            : undefined
        return {
          ...result,
          persisted: false as const,
          familyRevision: h.agentRevision,
          label: person?.label,
          avatar: person?.avatar,
          canManage: member(h, ctx.actorId).role === 'owner'
        }
      })
    },
    'memory.explain': async (x) => {
      const data = await snapshot(ctx, x.familyId, false)
      return ctx.db.run(async (tx) => {
        const h = await ctx.access(tx, x.familyId)
        requireVersion(h.agentRevision, data.revision)
        const m = member(h, ctx.actorId),
          canManage = m.role === 'owner'
        const { controls, policies, observations, unavailable } = candidates(h, data, ctx.now())
        return {
          preferences: preferences(h, data.entries, ctx.now()),
          revision: h.agentRevision,
          canManage,
          autoEnabled: controls.autoEnabled,
          learningPaused: controls.learningPaused,
          policies: policies.map((p) => ({
            scope: range(p.scope),
            mode: p.mode,
            caregiverId: p.caregiverId,
            validUntil: p.validUntil
          })),
          unavailable: unavailable
            .filter((p) => p.caregiverId === m.caregiverId)
            .map(({ startAt, endAt }) => ({ startAt, endAt })),
          records: observations
            .sort((a, b) => b.observedAt - a.observedAt)
            .map((o) => ({
              taskId: o.taskId,
              scope: range(o.scope),
              caregiverId: o.caregiverId,
              confirmed: o.state === 'confirmed',
              observedAt: o.observedAt,
              canCorrect: canManage || o.caregiverId === m.caregiverId
            }))
        }
      })
    }
  }
}
