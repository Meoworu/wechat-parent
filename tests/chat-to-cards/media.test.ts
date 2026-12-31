import { expect, test, vi } from 'vitest'
import { Chat } from '../../apps/miniprogram/src/services/chat/turn'
import { Conversation } from '../../apps/miniprogram/src/services/chat/session'
import { cloudRecognition } from '../../apps/miniprogram/src/services/chat/adapter'
import { home, deferred } from './fixtures'
import type { ImageInput } from '../../packages/contracts/src'
const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
test('只发图也能出卡，图片和路径不进入会话，同一轮只调一次', async () => {
  const calls: string[] = []
  const adapter = cloudRecognition(async <T>(_name: string, action: string, body: object) => {
    calls.push(action)
    if (action === 'upload.prepare') return { uploadId: 'file' } as T
    const x = body as ImageInput
    expect(x.imageBase64).toBe(image)
    const evidence = [{ segmentId: x.partId, start: 0, end: 2 }]
    return {
      operationId: x.operationId,
      partId: x.partId,
      proposals: [
        {
          op: 'create',
          kind: 'list',
          title: '春游',
          facts: [{ kind: 'meeting', title: '集合', evidence }],
          evidence,
          hints: []
        }
      ]
    } as T
  })
  const chat = new Chat(
    new Conversation(home(), () => home()),
    adapter,
    () => '2026-12-28',
    () => {}
  )
  await chat.send('', image)
  expect(chat.cards.size).toBe(1)
  expect(calls).toEqual(['upload.prepare', 'chat.interpret'])
  expect(JSON.stringify(chat.messages)).not.toContain(image)
})
test('等待登记时切换家庭，禁止继续发图或覆盖新家庭', async () => {
  const wait = deferred<void>()
  const spy = vi.fn(async <T>() => {
    await wait.promise
    return { uploadId: 'id' } as T
  })
  const chat = new Chat(
    new Conversation(home(), () => home()),
    cloudRecognition(async <T>() => (await spy()) as T),
    () => '2026-12-28',
    () => {}
  )
  const pending = chat.send('补充', image)
  chat.close()
  wait.resolve()
  await pending
  expect(spy.mock.calls.length).toBeLessThanOrEqual(1)
  expect(chat.cards.size).toBe(0)
})

test('带补充的截图不把私人安排当成老师要求，保留一级和子项', async () => {
  const { mockChat, examples } = await import('../../apps/miniprogram/src/services/mock/notice')
  const { Runtime } = await import('../../apps/miniprogram/src/services/mock/runtime')
  const { groups } = await import('../../apps/miniprogram/src/services/chat/group')
  const adapter = cloudRecognition(async <T>(_name: string, action: string, body: object) => {
    if (action === 'upload.prepare') return { uploadId: 'id' } as T
    const x = body as ImageInput
    expect(x.caption).toBe('再带雨伞')
    return (await mockChat(new Runtime(), {
      operationId: x.operationId,
      partId: x.partId,
      kind: 'text',
      attempt: 1,
      date: x.date,
      timezone: x.timezone,
      segments: [{ segmentId: x.partId, text: examples.spring.text + x.caption }]
    })) as T
  })
  const chat = new Chat(
    new Conversation(home(), () => home()),
    adapter,
    () => '2026-12-28',
    () => {}
  )
  await chat.send('再带雨伞', image)
  const card = [...chat.cards.values()][0]
  expect(card.kind).toBe('home')
  expect(card.rows.every((r) => r.scope === 'home')).toBe(true)
  expect(groups(card)).toHaveLength(2)
  expect(groups(card)[1].checks).toHaveLength(4)
})

test('多图按选择顺序出卡，文字与转写一次分析，部分失败只重试缺失图片', async () => {
  const calls: string[] = []
  const make = (x: { operationId: string; partId: string }, title: string) => {
    const evidence = [{ segmentId: x.partId, start: 0, end: 2 }]
    return {
      operationId: x.operationId,
      partId: x.partId,
      proposals: [
        {
          op: 'create' as const,
          kind: 'home' as const,
          title,
          facts: [{ kind: 'item' as const, title, evidence }],
          evidence,
          hints: []
        }
      ]
    }
  }
  const chat = new Chat(
    new Conversation(home(), () => home()),
    {
      status: async () => 'unknown',
      image: async (x) => {
        calls.push(x.imageBase64)
        if (x.imageBase64 === '图二' && x.attempt === 1) throw Error()
        return make(x, x.imageBase64)
      },
      interpret: async (x) => {
        const label = x.segments.map((s) => s.text).join('+')
        calls.push(label)
        return make(x, label)
      }
    },
    () => '2026-12-29',
    () => {}
  )
  const m = await chat.sendParts(['图一', '图二', '图三'], ['周三', '带水'])
  expect(calls).toEqual(['图一', '图二', '图三', '周三+带水'])
  expect(m.cards).toHaveLength(3)
  expect(m.reply).toContain('第 2 张')
  await chat.retryParts(m, ['图一', '图二', '图三'])
  expect(calls.slice(4)).toEqual(['图二'])
  expect(m.cards?.map((id) => chat.cards.get(id)?.title)).toEqual(['图一', '图二', '图三', '周三+带水'])
  expect(JSON.stringify(m.turn)).not.toContain('图一')
})
test('取消录音、切家后的转写、临时文件清扫与粘贴退路', async () => {
  const { Recording, localImage, clean } = await import('../../apps/miniprogram/src/services/chat/cleanup')
  const r = new Recording()
  const token = r.start()
  r.cancel()
  expect(r.finish(token, true)).toBe(false)
  expect(r.finish(r.start(), false)).toBe(false)
  expect(localImage('https://example.com/xx.jpg')).toBe(false)
  expect(localImage('wxfile://tmp/review.jpg')).toBe(true)
  expect(localImage('')).toBe(false)
  const remove = vi.fn(async (path: string) => {
    if (path.includes('retry')) throw Error()
  })
  const next = await clean(
    ['wxfile://tmp/retry.mp3', 'wxfile://tmp/ok.mp3', 'https://example.com/a.mp3', 'wxfile://tmp/photo.jpg'],
    remove
  )
  expect(remove).toHaveBeenCalledTimes(2)
  expect(next).toEqual(['wxfile://tmp/retry.mp3'])
})
test('删除中间一张不改顺序，重叠的通知保留一份物品和待确认的时刻', async () => {
  const { deletePhoto } = await import('../../apps/miniprogram/src/services/chat/cleanup')
  expect(deletePhoto(['a', 'b', 'c'], 1)).toEqual(['a', 'c'])
  const chat = new Chat(
    new Conversation(home(), () => home()),
    {
      status: async () => 'unknown',
      interpret: async () => {
        throw Error()
      },
      image: async (x) => {
        const evidence = [{ segmentId: x.partId, start: 0, end: 2 }]
        return {
          operationId: x.operationId,
          partId: x.partId,
          proposals: [
            {
              op: 'create',
              kind: 'home',
              title: '春游',
              facts: [
                { kind: 'meeting', title: '集合', date: '2026-12-31', time: x.imageBase64, evidence },
                { kind: 'item', title: '水壶', evidence }
              ],
              evidence,
              hints: []
            }
          ]
        }
      }
    },
    () => '2026-12-29',
    () => {}
  )
  const m = await chat.sendParts(['07:00', '07:30'], [])
  expect(m.cards).toHaveLength(1)
  const c = chat.cards.get(m.card!)!
  expect(c.rows).toHaveLength(2)
  expect(c.rows[0].candidates).toEqual(['07:00', '07:30'])
})
test('只允许本人当前回合转写，失联先查状态，纠错不再上传录音', async () => {
  const calls: string[] = []
  const adapter = cloudRecognition(async <T>(_n: string, action: string, input: object) => {
    calls.push(action)
    if (action === 'upload.prepare') return { uploadId: 'id' } as T
    if (action === 'chat.transcribe')
      return { partId: (input as { partId: string }).partId, text: '七点' } as T
    return true as T
  })
  expect(await adapter.voiceAvailable!()).toBe(true)
  await expect(adapter.transcribe!('a'.repeat(88), () => false)).rejects.toThrow()
  expect(await adapter.transcribe!('a'.repeat(88), () => true)).toBe('七点')
  expect(calls).toEqual(['chat.voiceAvailable', 'upload.prepare', 'chat.transcribe'])
})
