export function newId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
}

import { CommandError, type Bus, type Input, type Saved, type WriteAction } from '@orange/contracts'

export async function save<K extends WriteAction>(
  bus: Bus,
  action: K,
  input: Input<K>,
  checkFirst = false
): Promise<Saved> {
  const { familyId, operationId } = input
  const targetId = 'localItemId' in input ? input.localItemId : input.taskId
  async function check() {
    try {
      return await bus.call('operation.status', { familyId, operationId, targetId })
    } catch {
      throw new CommandError('CHECK_STATUS')
    }
  }
  if (checkFirst) {
    const receipt = await check()
    if (receipt) return receipt
  }
  try {
    return await bus.call(action, input)
  } catch (error) {
    if (!(error instanceof CommandError) || error.code !== 'CHECK_STATUS') throw error
    const receipt = await check()
    if (receipt) return receipt
    throw error
  }
}

// 切家回包丢失时以当前会话为准，不在旧页面继续操作。
export async function selectHome(bus: Bus, familyId: string) {
  try {
    return await bus.call('family.select', { familyId, operationId: newId() })
  } catch (e) {
    if (!(e instanceof CommandError) || e.code !== 'CHECK_STATUS') throw e
    const current = await bus.call('session.open', {})
    if (current.familyId !== familyId) throw e
    return current
  }
}

// 每次确认只在当前页面内保留一个操作号。换内容或确认成功后重新取号。
export function operationFor() {
  let last: string | undefined,
    id = ''
  return (input: unknown) => {
    const payload = JSON.stringify(input)
    if (!id || last !== payload) {
      last = payload
      id = newId()
    }
    return id
  }
}
