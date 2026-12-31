import { requireVersion } from '@orange/contracts'
import type { Transaction } from '../../../cloudfunctions/family/core/transaction'

export const controls = (familyId: string) => ({
  familyId,
  revision: 0,
  epoch: 1,
  learningPaused: false,
  autoEnabled: false,
  timezone: 'Asia/Shanghai'
})
export type Controls = ReturnType<typeof controls>
export async function changeControls(
  tx: Pick<Transaction, 'advanceAgent'>,
  current: Controls,
  expected: number,
  patch: Partial<Pick<Controls, 'autoEnabled' | 'learningPaused'>>
) {
  requireVersion(current.revision, expected)
  await tx.advanceAgent(current.familyId)
  return { ...current, ...patch, revision: current.revision + 1 }
}
