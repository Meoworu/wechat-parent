import Taro from '@tarojs/taro'
import type { Session } from '@orange/contracts'
import { bus } from '..'
import { History } from './history'

const key = 'orange:chat:recent:1'
let base = 0,
  local = 0,
  epoch = 0
export const recent = new History(
  {
    read: () => Taro.getStorageSync(key),
    write: (v) => Taro.setStorageSync(key, v)
  },
  () => {
    const elapsed = Date.now() - local
    return base && elapsed >= 0 && elapsed < 120000 ? base + elapsed : 0
  }
)
export async function syncHistory(session?: Session) {
  const seq = ++epoch
  try {
    const time = await bus.call('chat.clock', {})
    if (seq !== epoch || !Number.isSafeInteger(time)) return false
    local = Date.now()
    base = time
    return recent.sweep(session)
  } catch {
    return false
  }
}
