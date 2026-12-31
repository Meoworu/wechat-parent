import { homeKey, bump, type Database, type Home } from '../family/core/cloudbase'
import { closeGeneral, type GeneralInvite } from '../family/invites/state'

export async function sweepInvites(db: Database, now = Date.now()) {
  for (const state of ['pending', 'reviewing', 'expired', 'rejected', 'withdrawn', 'cancelled']) {
    const rows = await db.query<GeneralInvite>({ kind: 'generalInvite', state }, now)
    for (const row of rows)
      await db.run(async (tx) => {
        const key = homeKey(row.familyId)
        await tx.lockHome?.(key)
        const i = await tx.get<GeneralInvite>(row.id)
        if (
          !i ||
          i.kind !== 'generalInvite' ||
          i.familyId !== row.familyId ||
          i.state !== state ||
          !i.due ||
          i.due > now
        )
          return
        if (i.state !== 'pending' && i.state !== 'reviewing') {
          await tx.remove(row.id)
          return
        }
        if (i.expiresAt > now) return
        const h = await tx.get<Home>(key)
        if (!h) {
          await tx.remove(row.id)
          return
        }
        closeGeneral(h, i, 'expired', now)
        await tx.put(row.id, i)
        await bump(tx, h, false)
      })
  }
}
