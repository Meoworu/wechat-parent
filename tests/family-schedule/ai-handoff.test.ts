import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AiHandoff, reviewRoute } from '../../apps/miniprogram/src/services/ai-handoff'

const event = (pageId: number, payload: unknown) =>
  ({ pageId, query: 'mode=wechatAI', path: '/pages/review/index', payload })
let bridge: AiHandoff
beforeEach(() => {
  vi.useFakeTimers()
  bridge = new AiHandoff()
})
afterEach(() => { vi.useRealTimers() })

test('AI-02 页面和事件交错，首次结果按页取走，重放不能覆盖或再取', () => {
  const a = vi.fn(), b = vi.fn(), again = vi.fn()
  bridge.wait(1, a)
  bridge.receive({ ...event(2, '家长会'), path: 'pages/review/index' })
  bridge.receive(event(2, '覆盖'))
  bridge.receive(event(1, '春游'))
  bridge.wait(2, b)
  bridge.receive(event(1, '重复'))
  bridge.wait(1, again)
  vi.advanceTimersByTime(61000)
  expect(a.mock.calls).toEqual([['春游']])
  expect(b.mock.calls).toEqual([['家长会']])
  expect(again.mock.calls).toEqual([[undefined]])
})
test('AI-03 错误路径、模式、实例号及混合参数不能领取，普通入口单独处理', () => {
  const got = vi.fn()
  bridge.wait(0, got)
  for (const patch of [{ path: '/pages/home/index' }, { query: 'mode=draft' }, { query: 'mode=wechatAI&draft=x' },
    { pageId: '0' }, { pageId: -1 }, { pageId: NaN }]) bridge.receive({ ...event(0,'错误'), ...patch })
  expect(got).not.toHaveBeenCalled()
  bridge.receive(event(0,'正确'))
  expect(got).toHaveBeenCalledWith('正确')
  expect(reviewRoute({ draft: 'x' })).toBe('draft')
  expect(reviewRoute({ source: 'x' })).toBe('source')
  expect(reviewRoute({ mode: 'wechatAI' })).toBe('ai')
  for (const params of [{ draft: 'a', source: 'b' }, { mode: 'bad' }, { mode: 'wechatAI', draft: '' },
    { mode: 'wechatAI', source: 'b' }, { mode: 'wechatAI', familyId: 'A' }])
    expect(reviewRoute(params)).toBe('invalid')
})
test.each(['timeout', 'unload', 'switch'])('AI-03 %s 后丢弃迟到事件及旧页面', reason => {
  const got = vi.fn()
  const leave = bridge.wait(1, got)
  bridge.receive(event(2, '旧草稿'))
  if (reason === 'switch') bridge.reset()
  if (reason === 'unload') leave()
  vi.advanceTimersByTime(60001)
  bridge.receive(event(1, '迟到'))
  bridge.wait(1, got)
  bridge.wait(2, got)
  expect(got.mock.calls.every(([data]) => data === undefined)).toBe(true)
  expect(got).toHaveBeenCalledTimes(reason === 'unload' ? 2 : 3)
})
test('AI-07 不支持或注册失败安全降级，重复启动只监听一次', () => {
  expect(bridge.listen({})).toBe(false)
  expect(bridge.listen({ onAgentHandoff() { throw Error() } })).toBe(false)
  const onAgentHandoff = vi.fn()
  bridge.listen({ onAgentHandoff })
  bridge.listen({ onAgentHandoff })
  expect(onAgentHandoff).toHaveBeenCalledTimes(1)
})

vi.mock('@tarojs/taro', () => ({ default: { getCurrentInstance: vi.fn(), navigateTo: vi.fn() } }))
import { nativePageId, readAiReview, startReview, takeDraft } from '../../apps/miniprogram/src/services/review'

test('AI-03 跨上海午夜不滚动明天，编辑提示不进入事实，过期和非法载荷无法打开', () => {
  const payload = { schemaVersion: 1, draftRef: 'example_relative', createdAt: '2026-12-29T15:59:00Z',
    notice: { title: '家长会', items: [{ kind: 'meeting', title: '集合', time: '15:00' }] },
    dateHints: [{ index: 0, label: '明天' }] }
  const now = Date.parse('2026-12-29T16:01:00Z')
  const card = readAiReview(payload, 'Asia/Shanghai', now)!
  expect(card.crossedDay).toBe(true)
  expect(card.hints.get(card.review.reviewedItems[0].itemId)).toBe('明天')
  expect(card.review.reviewedItems[0].date).toBeUndefined()
  expect(JSON.stringify(card.review)).not.toMatch(/明天|example_relative/)
  expect(readAiReview(payload, 'Asia/Shanghai', now + 86400000)).toBeUndefined()
  expect(readAiReview({ ...payload, familyId: 'B' }, 'Asia/Shanghai', now)).toBeUndefined()
  expect(readAiReview(undefined, 'Asia/Shanghai', now)).toBeUndefined()
})

test('AI-07 原生页面按实例取号，缺接口不取其他页，普通手填的键只能取一次', async () => {
  const { default: taro } = await import('@tarojs/taro')
  const page = { id: 128, getPageId() { return this.id } }
  vi.mocked(taro.getCurrentInstance).mockReturnValueOnce({ page } as never)
  expect(nativePageId()).toBe(128)
  expect(nativePageId()).toBeUndefined()
  const manual = { title: '班级清单', items: [] }
  await startReview(manual)
  const url = vi.mocked(taro.navigateTo).mock.calls[0][0].url
  expect(url).toMatch(/^\/pages\/review\/index\?draft=[\w-]+$/)
  const key = url.split('=')[1]
  expect(takeDraft(key)).toEqual(manual)
  expect(takeDraft(key)).toBeUndefined()
})

test('Nightly 的 pageId 字符串与数字不混用，按原值领取', () => {
  const got = vi.fn()
  bridge.receive({ ...event(13, '字符串编号'), pageId: 'pageId:13' })
  bridge.wait('pageId:13', got)
  bridge.wait(13, got)
  bridge.receive(event(13, '数字编号'))
  expect(got.mock.calls).toEqual([['字符串编号'], ['数字编号']])
})

test('会话未就绪即退出或切家，先到和后到的载荷都不得重开', () => {
  const got = vi.fn()
  const generation = bridge.generation
  bridge.receive(event(31, '先到'))
  bridge.discard(31)
  bridge.discard(32)
  bridge.receive(event(32, '后到'))
  bridge.wait(31, got)
  bridge.wait(32, got)
  expect(got.mock.calls).toEqual([[undefined], [undefined]])
  bridge.reset()
  expect(bridge.generation).not.toBe(generation)
})
