import type { Database } from '../family/core/cloudbase'
import { reconcileHelp } from '../family/handoff/invalidate'
export async function sweepHandoffs(db: Database, now = Date.now()) {
  const rows = await db.query<{ id: string }>({ kind: 'handoff', state: 'pending' }, now)
  for (const r of rows.slice(0, 40)) await reconcileHelp(db, r.id, now)
}
