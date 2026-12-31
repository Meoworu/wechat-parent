import { rangeKey, requireVersion, type Handlers, type Update } from '@orange/contracts'
import { unavailable } from '@orange/family-agent'
import { ensure, key, member, type Context, type Home, type Tx } from '../core/cloudbase'
import { generation, settings, type Entry } from './repository'

export function change(
  ctx: Context,
  action: string,
  x: Update,
  work: (tx: Tx, h: Home) => Promise<void>,
  owner = true
) {
  return ctx.write(action, x, async (tx, h, prior) => {
    if (owner) ensure(member(h, ctx.actorId).role === 'owner')
    if (!prior) {
      requireVersion(h.agentRevision, x.expectedVersion)
      await work(tx, h)
    }
    return { value: undefined, id: h.familyId, changed: !prior }
  })
}
export function policies(ctx: Context): Partial<Handlers> {
  return {
    'policy.set': (x) =>
      change(ctx, 'policy.set', x, async (tx, h) => {
        const { familyId, scope, caregiverId, validUntil, mode } = x
        ensure(h.roster.children.some((c) => c.childId === scope.childId))
        if (caregiverId) ensure(h.roster.caregivers.some((c) => c.caregiverId === caregiverId))
        ensure(
          (validUntil === undefined || validUntil > ctx.now()) &&
            (mode === 'suggest' || (mode === 'fixed') === !!caregiverId),
          'INVALID_INPUT'
        )
        const id = key('policy', familyId, rangeKey(scope))
        await tx.put(id, {
          id,
          kind: 'agent',
          familyId,
          type: 'policy',
          due: validUntil,
          state: validUntil ? 'pending' : undefined,
          value: {
            policyId: id,
            scope: { ...scope, familyId },
            mode,
            caregiverId,
            validFrom: ctx.now(),
            validUntil,
            epoch: settings(h).epoch,
            scopeEpoch: generation(h, scope),
            version: h.agentRevision + 1
          }
        } satisfies Entry)
      }),
    'availability.set': (x) =>
      change(
        ctx,
        'availability.set',
        x,
        async (tx, h) => {
          const { familyId, startAt, endAt } = x,
            caregiverId = member(h, ctx.actorId).caregiverId
          ensure(
            caregiverId &&
              h.roster.caregivers.some((c) => c.caregiverId === caregiverId && c.memberRef === ctx.actorId)
          )
          const id = key('absence', familyId, caregiverId, String(startAt), String(endAt))
          const value = unavailable({ familyId, caregiverId }, startAt, endAt, h.agentRevision + 1)
          if (x.remove) {
            if (await tx.get(id)) await tx.remove(id)
          } else
            await tx.put(id, {
              id,
              kind: 'agent',
              familyId,
              type: 'absence',
              state: 'pending',
              due: endAt,
              value
            } satisfies Entry)
        },
        false
      )
  }
}
