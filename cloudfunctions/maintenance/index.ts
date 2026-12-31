import { sweepHandoffs } from './handoff'
import { sweepInvites } from './invites'
import { sweepAgent } from './agent'
import { platform, database } from '../family/core/sdk'
import { ensure } from '../family/core/cloudbase'
import { uploads } from './uploads'
import { scan, sender } from './reminders'
import { sweepActivities, retireLinks, sweepUsage } from './retire'
export async function main(event: { Type: string; TriggerName: string }) {
  const sdk = platform(),
    db = database(sdk)
  ensure(!sdk.getWXContext().OPENID && event.Type === 'Timer' && event.TriggerName === 'orangeMinute')
  const jobs = await Promise.allSettled([
    sweepHandoffs(db),
    sweepInvites(db),
    sweepAgent(db),
    uploads(db).sweep(),
    scan(db, sender(sdk)),
    sweepActivities(db),
    retireLinks(db),
    sweepUsage(db),
    (async () => {
      const before = Date.now()
      for (const kind of ['parse', 'receipt', 'changeReview', 'tripReview', 'helpDraft']) {
        for (const row of await db.query<{ id: string }>({ kind, state: 'pending' }, before)) {
          await db.run(async (tx) => {
            const live = await tx.get<{ kind: string; due: number }>(row.id)
            if (live?.kind === kind && live.due <= before) await tx.remove(row.id)
          })
        }
      }
    })()
  ])
  return { ok: jobs.every((j) => j.status === 'fulfilled') }
}
