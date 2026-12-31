import { observe, temporary } from '@orange/family-agent'
import { CommandError, rangeKey, type Task } from '@orange/contracts'
import type { Home, Tx, Context } from '../core/cloudbase'
import type { Row } from '../tasks/commands'
import { decision } from './history'
import { generation, observationId, occupy, schedule, settings, valid, type Entry } from './repository'

export function first(ctx: Context, tx: Tx, h: Home, t: Task) {
  if (t.manualLock) return
  const data = tx.candidates
  if (!data) return
  try {
    const d = decision(h, t, data, ctx.now())
    ctx.extensions.firstAssignment(t, d)
    if (d.decision !== 'assign' && d.decision !== 'propose') return
    Object.assign(t, {
      childId: d.scope?.childId,
      plannedCaregiverId: d.plannedCaregiverId,
      responsibleCaregiverId: d.responsibleCaregiverId,
      assignmentState: d.decision === 'assign' ? 'confirmed' : 'proposed',
      assignmentSource: 'automatic',
      assignmentVersion: 1
    })
    occupy(data.busy, t)
  } catch (error) {
    if (error instanceof CommandError && error.code !== 'MANUAL_AVAILABLE' && error.code !== 'UNAVAILABLE')
      throw error
  }
}
export async function evidence(tx: Tx, h: Home, row: Row, now: number, action: string) {
  const t = row.task,
    { familyId, taskId } = t,
    id = observationId(familyId, taskId)
  const old = await tx.get<Entry>(id)
  const { scope } = schedule(h, t)
  const c = settings(h),
    caregiverId = t.responsibleCaregiverId ?? t.plannedCaregiverId
  const stamp = scope && [c.epoch, generation(h, scope), c.learningVersion].join('-')
  if (
    action === 'task.edit' &&
    old?.type === 'observation' &&
    scope &&
    valid(h, old, now) &&
    rangeKey(scope) === rangeKey(old.value.scope)
  )
    return
  const confirming = action === 'assignment.confirm'
  if (t.assignmentSource === 'automatic' && !confirming) {
    if (scope && action === 'task.create' && !c.learningPaused) row.learning = stamp
    else delete row.learning
    if (old) await tx.remove(id)
    return
  }
  const eligible =
    scope &&
    caregiverId &&
    !c.learningPaused &&
    !t.temporary &&
    !t.handoffId &&
    !t.done &&
    action !== 'task.edit' &&
    (!confirming || row.learning === stamp)
  if (!confirming) row.learning = eligible ? stamp : undefined
  if (!eligible) {
    if (old) await tx.remove(id)
    return
  }
  const [value] = observe(old?.type === 'observation' && valid(h, old, now) ? [old.value] : [], {
    familyId,
    taskId,
    scope,
    caregiverId,
    observedAt: now,
    epoch: c.epoch,
    scopeEpoch: generation(h, scope),
    assignmentVersion: t.assignmentVersion ?? 1,
    source: confirming ? 'confirm' : t.responsibleCaregiverId ? 'manual' : 'select'
  })
  if (value)
    await tx.put(id, {
      id,
      kind: 'agent',
      familyId,
      type: 'observation',
      state: 'pending',
      due: value.expiresAt,
      value
    } satisfies Entry)
}
// 仅供已校验交接指针的内部事务使用，不注册为客户端命令。
export async function handoffChanged(tx: Tx, t: Task) {
  if (!t.done || !t.temporary || !t.handoffId) return
  const id = observationId(t.familyId, t.taskId),
    entry = await tx.get<Entry>(id)
  if (
    entry?.type === 'observation' &&
    !temporary([entry.value], {
      familyId: t.familyId,
      taskId: t.taskId,
      assignmentVersion: t.assignmentVersion ?? 0,
      kind: 'completed'
    }).length
  )
    await tx.remove(id)
}
