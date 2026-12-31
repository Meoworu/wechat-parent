type Params = Record<string, string | undefined>
export function reviewRoute(params: Params) {
  const keys = Object.keys(params).filter(key => key !== '$taroTimestamp')
  if (keys.length !== 1) return 'invalid'
  if (params.mode === 'wechatAI') return 'ai'
  if (params.draft) return 'draft'
  if (params.source) return 'source'
  return 'invalid'
}

type Deliver = (payload: unknown) => void
type AgentHost = { onAgentHandoff?: (callback: Deliver) => void }
type Waiting = { timer: ReturnType<typeof setTimeout>, receivedAt: number } &
  ({ deliver: Deliver } | { payload: unknown })
// 文档为数字，Nightly 模拟器两端均返回 "pageId:数字"。保持原值精确匹配。
type PageId = number | string
function validId(id: unknown): id is PageId {
  return typeof id === 'number' ? Number.isSafeInteger(id) && id >= 0 :
    typeof id === 'string' && /^pageId:\d+$/.test(id)
}
const ttl = 60_000

export class AiHandoff {
  private waiting = new Map<PageId, Waiting>()
  // 微信页面实例退出后只留编号，防止重复回调及切家后的旧事件重新投递。
  private closed = new Set<PageId>()
  generation = 0
  supported = false
  listen(host?: AgentHost) {
    if (this.supported) return true
    try {
      if (!host?.onAgentHandoff) return false
      host.onAgentHandoff(event => this.receive(event))
      this.supported = true
    } catch { return false }
    return true
  }
  private close(id: PageId) {
    const entry = this.waiting.get(id)
    if (entry) clearTimeout(entry.timer)
    this.waiting.delete(id)
    this.closed.add(id)
  }
  private expire(id: PageId) {
    const entry = this.waiting.get(id)
    this.close(id)
    if (entry && 'deliver' in entry) entry.deliver(undefined)
  }
  private reserve(id: PageId, half: { deliver: Deliver } | { payload: unknown }) {
    this.waiting.set(id, { ...half, receivedAt: Date.now(), timer: setTimeout(() => this.expire(id), ttl) })
  }
  receive(event: unknown) {
    if (!event || typeof event !== 'object') return
    const { pageId, path, query, payload } = event as Record<string, unknown>
    if (!validId(pageId) || this.closed.has(pageId) || query !== 'mode=wechatAI' ||
        (path !== 'pages/review/index' && path !== '/pages/review/index')) return
    const entry = this.waiting.get(pageId)
    if (!entry) return this.reserve(pageId, { payload })
    if ('deliver' in entry) {
      this.close(pageId)
      entry.deliver(Date.now() - entry.receivedAt < ttl ? payload : undefined)
    }
  }
  wait(id: unknown, deliver: Deliver) {
    if (!validId(id) || this.closed.has(id)) {
      deliver(undefined)
      return () => {}
    }
    const entry = this.waiting.get(id)
    if (entry) {
      if ('payload' in entry) {
        this.close(id)
        deliver(Date.now() - entry.receivedAt < ttl ? entry.payload : undefined)
      } else deliver(undefined)
      return () => {}
    }
    this.reserve(id, { deliver })
    return () => this.close(id)
  }
  discard(id: unknown) {
    if (validId(id)) this.close(id)
  }
  reset() {
    this.generation++
    for (const id of this.waiting.keys()) this.expire(id)
  }
}

export const aiHandoff = new AiHandoff()
