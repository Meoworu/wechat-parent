import { activeLink, type Link } from '../family/activity/model'
import type { Response } from '../family/activity/state'
import { key, homeKey, type Database, type Home } from '../family/core/cloudbase'
import { currentTask, type Removal } from '../family/roster/commands'
import type { Row } from '../family/tasks/commands'
import { invalidate } from '../family/reminders/commands'

// 延迟清理使用不可复用的人物 ID。只处理仍引用该 ID 的行，不覆盖其后的改派和打卡。
export async function retireLinks(db: Database) {
  for (const job of await db.query<Removal>({ kind: 'retire', state: 'pending' }, Date.now())) {
    const rows = await db.query<Row>({ familyId: job.familyId, kind: 'task' })
    const related = ({ task: t }: Row) =>
      job.child
        ? t.childId === job.personId
        : [t.plannedCaregiverId, t.responsibleCaregiverId].includes(job.personId)
    const work = rows.filter(related)
    for (const { task } of work.slice(0, 12)) {
      await db.run(async (tx) => {
        await tx.lockHome?.(homeKey(job.familyId))
        const h = await tx.get<Home>(homeKey(job.familyId))
        const row = await tx.get<Row>(task.taskId)
        if (!h || !row || !related(row) || row.familyId !== job.familyId) return
        currentTask(h, row.task)
        row.task.updatedAt = new Date().toISOString()
        await invalidate(tx, task.taskId, Date.now())
        await tx.put(task.taskId, row)
      })
    }
    if (work.length <= 12) await db.run((tx) => tx.remove(job.id))
  }
}

export async function sweepUsage(db: Database, before = Date.now()) {
  for (const row of await db.query<{ id: string }>({ kind: 'chatUsage', state: 'pending' }, before)) {
    await db.run(async (tx) => {
      const live = await tx.get<{ kind: string; due: number }>(row.id)
      if (live?.kind === 'chatUsage' && live.due <= before) await tx.remove(row.id)
    })
  }
}

export async function sweepActivities(db: Database, before = Date.now()) {
  const links = await db.query<Link>({ kind: 'activityLink', state: 'pending' }, before)
  for (const l of links.slice(0, 60))
    await db.run(async (tx) => {
      if (!l.id) return
      await tx.lockActivity?.(key('act', l.activityId))
      if (l.targetKind === 'family') await tx.lockHome?.(homeKey(l.targetId))
      const live = await tx.get<Link>(l.id)
      if (!live?.active || live.version !== l.version || live.due === undefined || live.due > before) return
      const h = l.targetKind === 'family' ? await tx.get<Home>(homeKey(l.targetId)) : undefined
      const r = await tx.get<Response>(key('response', l.activityId, l.actorId))
      if (activeLink(live, r, h)) await tx.put(l.id, { ...live, due: before + 86400000 })
      else await tx.put(l.id, { ...live, state: 'inactive', active: false, due: undefined })
    })
  for (const kind of ['actPreview', 'actPending', 'actReview', 'actTargetReview', 'actReceipt']) {
    const rows = await db.query<{ id: string }>({ kind, state: 'pending' }, before)
    for (const { id } of rows.slice(0, 60))
      await db.run(async (tx) => {
        const live = await tx.get<{ kind: string; state: string; due: number }>(id)
        if (live?.kind === kind && live.state === 'pending' && live.due <= before) await tx.remove(id)
      })
  }
}
