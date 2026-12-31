import { homeKey, type Database, type Home } from '../family/core/cloudbase'
import { valid, type Entry } from '../family/agent/repository'
type Cleanup = {
  id: string
  familyId: string
  due: number
  created: number
  attempts: number
  kind: 'agentCleanup'
}
export async function sweepAgent(db: Database, now = Date.now()) {
  const windows = await db.query<import('../family/agent/windows').FollowUp>(
    { kind: 'followUp', state: 'pending' },
    now
  )
  for (const w of windows.slice(0, 12))
    await db
      .run(async (tx) => {
        const live = await tx.get<typeof w>(w.id)
        if (live?.kind === 'followUp' && live.lease === w.lease && live.due <= now) await tx.remove(w.id)
      })
      .catch(() => console.warn('FOLLOW_UP_CLEANUP_RETRY'))
  const expired = await db.query<Entry>({ kind: 'agent', state: 'pending' }, now)
  const jobs = await db.query<Cleanup>({ kind: 'agentCleanup', state: 'pending' }, now)
  const purge = (entries: Entry[]) =>
    db.run(async (tx) => {
      const homes = new Map<string, Home>()
      for (const e of entries) {
        if (!homes.has(e.familyId)) await tx.lockHome?.(homeKey(e.familyId))
        const live = await tx.get<Entry>(e.id)
        if (!live || live.kind !== 'agent' || live.familyId !== e.familyId) continue
        const h = homes.get(e.familyId) ?? (await tx.get<Home>(homeKey(e.familyId)))
        if (!h) continue
        homes.set(e.familyId, h)
        // 更新和清理使用同一家庭锁，复核当前文档代次，不能按旧查询结果直接删除。
        if (!valid(h, live, now)) await tx.remove(e.id)
      }
    })
  for (const e of expired.slice(0, 12)) {
    if (now - e.due! > 86400000) console.warn('AGENT_EXPIRY_DELAYED')
    try {
      await purge([e])
    } catch {
      console.warn('AGENT_EXPIRY_RETRY')
    }
  }
  for (const job of jobs.slice(0, 4)) {
    if (now - job.created > 86400000) console.warn('AGENT_CLEANUP_DELAYED')
    try {
      const h = await db.run((tx) => tx.get<Home>(homeKey(job.familyId)))
      if (!h) continue
      const rows = (await db.query<Entry>({ kind: 'agent', familyId: job.familyId })).filter(
        (e) => !valid(h, e, now)
      )
      if (rows.length) await purge(rows.slice(0, 8))
      if (rows.length <= 8) await db.run((tx) => tx.remove(job.id))
    } catch {
      await db.run(async (tx) => {
        const live = await tx.get<Cleanup>(job.id)
        if (live?.kind === 'agentCleanup')
          await tx.put(job.id, {
            ...live,
            attempts: live.attempts + 1,
            due: now + Math.min(3600000, 60000 * 2 ** live.attempts)
          })
      })
    }
  }
}
