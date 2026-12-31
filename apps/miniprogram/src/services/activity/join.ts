import { CommandError, type Bus, type ActivityOpen, type ActivityState } from '@orange/contracts'
export type Target = { targetKind: 'personal' } | { targetKind: 'family'; familyId: string }
export async function link(
  bus: Bus,
  a: ActivityOpen,
  ref: string,
  target: Target,
  state: ActivityState,
  operationId: string,
  mode: 'join' | 'unlink' | 'apply' | 'keep'
) {
  const r = a.myResponse
  if (!r || state.linkVersion === undefined || state.targetVersion === undefined)
    throw new CommandError('REVIEW_REQUIRED')
  const x = {
    ref,
    ...target,
    operationId,
    expectedLinkVersion: state.linkVersion,
    expectedResponseVersion: r.responseVersion,
    arrangementRevision: a.arrangementRevision
  }
  try {
    if (mode === 'unlink') return await bus.call('activity.unlink', x)
    return await bus.call('activity.join', {
      ...x,
      version: a.version,
      expectedTargetVersion: state.targetVersion,
      ...(mode === 'join'
        ? { intent: 'join' as const }
        : { intent: 'update' as const, reviewRef: state.reviewRef, decisions: mode })
    })
  } catch (e) {
    if ((e as CommandError).code !== 'CHECK_STATUS') throw e
    const result = await bus.call('activity.status', { ref, ...target, originalOperationId: operationId })
    if (!result.recorded || result.joined !== (mode !== 'unlink')) throw e
    return result
  }
}
