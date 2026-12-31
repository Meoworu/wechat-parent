import { type Context, key, homeKey, randomId, bump, DuplicateKey } from '../core/cloudbase'
import { find } from '../tasks/commands'
import { reference } from '../sources/commands'
import { invalidate } from '../reminders/commands'
import { stopHelp } from '../handoff/invalidate'
import { handlers } from './commands'
export function activityCommands(ctx: Context) {
  return handlers(activityEnv(ctx))
}
export function activityEnv(ctx: Context): import('./model').Env {
  return {
    ...ctx,
    key,
    homeKey,
    random: randomId,
    reference,
    find,
    get enabled() {
      return process.env.ORANGE_ACTIVITY !== 'off'
    },
    retry: (err) => err instanceof DuplicateKey,
    async save(tx, h, row, now, important, create) {
      h.hasActivities = true
      if (important) {
        await stopHelp(tx, h, row.task, now, true)
        await invalidate(tx, row.task.taskId, now)
      }
      if (create) await tx.insert(row.task.taskId, row)
      else await tx.put(row.task.taskId, row)
      await bump(tx, h)
    }
  }
}
