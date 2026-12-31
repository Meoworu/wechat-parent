import { expect, test, vi } from 'vitest'
import { execute, type Repository, type Receipt } from '../../cloudfunctions/family/core/transaction'
import { CommandError } from '../../packages/contracts/src'

test('先查权，再重放当前投影，变更和版本只写一次', async () => {
  let receipt: Receipt | undefined
  const tx = {
    authorize: vi.fn(), receipt: async () => receipt,
    save: async (value: Receipt) => { receipt = value },
    advanceView: vi.fn(), advanceAgent: vi.fn(), assignmentChanged: vi.fn()
  }
  const repo: Repository = { transaction: work => work(tx) }
  const key = { actorId: 'me', familyId: 'A', operationId: 'one',
    command: 'edit', targetId: 'a', payloadDigest: 'digest' }
  const mutate = vi.fn(async () => ({ changed: true, assignment: true }))
  const command = { ...key, expectedVersion: 1 }
  const run = () => execute(repo, command, {
    version: async () => receipt ? 2 : 1, mutate, project: async () => '当前结果'
  })
  expect(await run()).toEqual({ ok: true, data: '当前结果' })
  expect(await run()).toEqual({ ok: true, data: '当前结果' })
  for (const fn of [mutate, tx.advanceView, tx.advanceAgent, tx.assignmentChanged]) expect(fn).toHaveBeenCalledOnce()
  command.payloadDigest = 'different'
  expect(await run()).toEqual({ ok: false, code: 'IDEMPOTENCY_CONFLICT' })
  tx.authorize.mockRejectedValue(new CommandError('FORBIDDEN'))
  expect(await run()).toEqual({ ok: false, code: 'FORBIDDEN' })
})
