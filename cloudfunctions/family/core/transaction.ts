import { CommandError, failure, requireVersion, type Result, type ID } from '@orange/contracts'

interface Key { actorId: ID, familyId: ID, operationId: ID }
export interface Receipt extends Key {
  command: string
  targetId: ID
  payloadDigest: string
  outcomeCode: 'OK'
  expiresAt: string
}
export interface WriteIntent extends Omit<Receipt, 'outcomeCode' | 'expiresAt'> {
  expectedVersion?: number
}
export interface Transaction {
  // 每次验证调用身份、当前成员权限及目标归属，包括回执重放。
  authorize(intent: WriteIntent): Promise<void>
  receipt(key: Key): Promise<Receipt | undefined>
  save(receipt: Receipt): Promise<void>
  advanceView(familyId: ID): Promise<void>
  advanceAgent(familyId: ID): Promise<void>
  assignmentChanged(familyId: ID, targetId: ID): Promise<void>
}
export interface Repository<T extends Transaction = Transaction> {
  transaction<R>(work: (tx: T) => Promise<R>): Promise<R>
}
export interface Handler<T, R> {
  version(tx: T): Promise<number>
  mutate(tx: T): Promise<{ changed: boolean, assignment: boolean }>
  project(tx: T): Promise<R>
}

export class WriteConflict extends Error {}

// intent 由服务端构造，事务内只做按 ID 读写。回执不保存参数原文和结果快照。
export async function execute<T extends Transaction, R>(
  repo: Repository<T>, intent: WriteIntent, handler: Handler<T, R>
): Promise<Result<R>> {
  for (let attempt = 0; ; attempt++) {
    try {
      const data = await repo.transaction(async tx => {
        await tx.authorize(intent)
        const { actorId, familyId, operationId, command, targetId, payloadDigest, expectedVersion } = intent
        const key = { actorId, familyId, operationId }
        const previous = await tx.receipt(key)
        if (previous && Date.parse(previous.expiresAt) > Date.now()) {
          if (previous.command !== command || previous.targetId !== targetId || previous.payloadDigest !== payloadDigest)
            throw new CommandError('IDEMPOTENCY_CONFLICT')
          return handler.project(tx)
        }
        if (expectedVersion !== undefined) requireVersion(await handler.version(tx), expectedVersion)
        const change = await handler.mutate(tx)
        if (change.changed) {
          if (change.assignment) {
            await tx.advanceAgent(familyId)
            await tx.assignmentChanged(familyId, targetId)
          }
          await tx.advanceView(familyId)
        }
        await tx.save({ ...key, command, targetId, payloadDigest, outcomeCode: 'OK',
          expiresAt: new Date(Date.now() + 86400000).toISOString() })
        return handler.project(tx)
      })
      return { ok: true, data }
    } catch (error) {
      if (error instanceof WriteConflict && attempt < 2) continue
      return failure(error)
    }
  }
}
