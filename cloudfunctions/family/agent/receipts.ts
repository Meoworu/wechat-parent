import { createHash } from 'node:crypto'
import { CommandError } from '@orange/contracts'
import { execute, type Transaction, type Handler, type Repository, type WriteIntent } from '../core/transaction'

export function digest(payload: unknown) {
  const canonical = JSON.stringify(payload, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((k) => [k, value[k]])
        )
      : value
  )
  return createHash('sha256').update(canonical).digest('hex')
}
export async function status(tx: Transaction, intent: WriteIntent) {
  await tx.authorize(intent)
  const row = await tx.receipt(intent)
  if (!row || Date.parse(row.expiresAt) <= Date.now()) return 'CHECK_STATUS'
  if (
    row.command !== intent.command ||
    row.targetId !== intent.targetId ||
    row.payloadDigest !== intent.payloadDigest
  )
    throw new CommandError('IDEMPOTENCY_CONFLICT')
  return row.outcomeCode
}
// 创建按归属键查重。更新仍由 execute 在授权后核验预期版本。
export function withReceipt<T extends Transaction, R>(
  repo: Repository<T>,
  intent: WriteIntent,
  handler: Handler<T, R> & { exists(tx: T): Promise<boolean> }
) {
  return execute(repo, intent, {
    ...handler,
    mutate: async (tx) => ((await handler.exists(tx)) ? { changed: false, assignment: false } : handler.mutate(tx))
  })
}
