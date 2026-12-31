// 模拟器一次跳转的身份选择器。直接打开或转发同一条路径始终使用当前会话。
export function simulation() {
  let pending: string | undefined
  return {
    start(ref: string) {
      pending = ref
    },
    consume(ref: string) {
      const requested = pending === ref
      pending = undefined
      return requested
    }
  }
}
