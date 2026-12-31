import { CommandError, type Claim } from '@orange/contracts'

// 每次续建只发送同一个操作号。断开时由原按钮继续，不能生成新领取。
export async function resumeClaim(send: () => Promise<Claim>, current: () => boolean) {
  let result = await send()
  for (let i = 0; result.state === 'creating' && i < 16; i++) {
    await new Promise((resolve) => setTimeout(resolve, 300))
    if (!current()) throw new CommandError('FORBIDDEN')
    result = await send()
  }
  return result
}
