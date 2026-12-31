import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule, spring } from '../../apps/miniprogram/src/services/mock/schedule'
import { Store } from '../../apps/miniprogram/src/services/mock/store'
import { scenes } from '../../apps/miniprogram/src/services/mock/scenes'

export const familyId = 'A'
export const scope = { childId: 'child-1', taskKind: 'clothing', dayKind: 'weekday', timeBand: 'morning' } as const
export const draft = {
  title: '穿运动校服',
  homeSchedule: { date: '2026-12-30', precision: 'minute' as const, time: '07:00' }
}
export const pickup = { title: '接大宝放学', homeSchedule: { ...draft.homeSchedule, time: '16:30' } }
export function local() {
  const rt = new Runtime(),
    store = new Store(scenes(spring()))
  const open = () => createSchedule(rt, [], undefined, undefined, store)
  const bus = open()
  let i = 0
  const op = () => ({ familyId, operationId: 'op' + ++i })
  const version = () => ({ ...op(), expectedVersion: store.data.revisions.A ?? 5 })
  const memory = () => bus.call('memory.explain', { familyId })
  const policy = () => bus.call('policy.set', { ...version(), scope, mode: 'fixed', caregiverId: 'dad' })
  const enable = () => bus.call('settings.update', { ...version(), autoEnabled: true })
  return { rt, store, open, bus, op, version, memory, policy, enable }
}
