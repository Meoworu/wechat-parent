import { expect, test, vi } from 'vitest'
import { uploads } from '../../cloudfunctions/maintenance/uploads'
import { recognize, status } from '../../cloudfunctions/parse-notice/guard'
import { interpretImage } from '../../cloudfunctions/parse-notice/image'
import { setup } from './schedule-fixture'
import { message } from '../chat-to-cards/fixtures'
import type { ImageInput } from '../../packages/contracts/src'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const budget = { total: 1, personal: 1 }
const { segments, ...base } = message()
const input = (uploadId: string): ImageInput => ({ ...base, kind: 'image', imageBase64: png, uploadId })
const text = '周三春游早上8点学校东门集合'
const raw = {
  transcript: text,
  proposals: [
    {
      op: 'create',
      kind: 'list',
      title: '春游',
      facts: [
        {
          kind: 'meeting',
          title: '集合',
          time: '08:00',
          place: '学校东门',
          evidence: [{ segmentId: '0', quote: text }]
        }
      ],
      hints: [],
      evidence: [{ segmentId: '0', quote: text }]
    }
  ]
}
test('图片登记只供本人当前片段一次使用，不与旧入口混用，重复发送先查状态', async () => {
  const { db, docs, now } = setup(),
    files = uploads(db, now)
  const { uploadId } = await files.prepare('a', base.partId),
    x = input(uploadId)
  await expect(files.take('a', uploadId)).rejects.toThrow()
  const call = vi.fn(async () => true)
  await expect(recognize(db, 'b', x, budget, call, now)).rejects.toThrow()
  await expect(recognize(db, 'a', { ...x, partId: 'other' }, budget, call, now)).rejects.toThrow()
  await recognize(db, 'a', x, budget, call, now)
  await expect(recognize(db, 'a', x, budget, call, now)).rejects.toThrow('CHECK_STATUS')
  const q = { operationId: x.operationId, partId: x.partId, kind: x.kind }
  expect(await status(db, 'a', q, now)).toBe('completed')
  expect(await status(db, 'a', { ...q, kind: 'text' }, now)).toBe('unknown')
  const next = await files.prepare('a', base.partId)
  await expect(
    recognize(db, 'a', { ...input(next.uploadId), operationId: 'new' }, budget, call, now)
  ).rejects.toThrow('MANUAL_AVAILABLE')
  expect(call).toHaveBeenCalledOnce()
  expect(docs().some((row) => row.kind === 'upload')).toBe(false)
  expect(JSON.stringify(docs())).not.toContain('iVBOR')
})
test.each(['https://example.com/img', 'ZmFrZQ==', png + '=', png + 'a'.repeat(91000)])(
  '拒绝伪造或过大的图片 %#',
  async (imageBase64) => {
    const { db, now, docs } = setup(),
      files = uploads(db, now)
    const { uploadId } = await files.prepare('a', base.partId)
    const call = vi.fn()
    await expect(recognize(db, 'a', { ...input(uploadId), imageBase64 }, budget, call, now)).rejects.toThrow()
    expect(call).not.toHaveBeenCalled()
    expect(docs().some((row) => row.kind === 'upload')).toBe(false)
  }
)
test('截图候选只引用本图和补充，拒绝虚构地点、指令和外来证据', async () => {
  const x = input('ref')
  const result = await interpretImage(x, async () => structuredClone(raw))
  expect(result.proposals[0].evidence[0].segmentId).toBe(x.partId)
  for (const patch of [
    { place: '西门' },
    { command: 'confirm' },
    { evidence: [{ segmentId: 'other', quote: text }] }
  ]) {
    const reply = structuredClone(raw)
    Object.assign(reply.proposals[0].facts[0], patch)
    await expect(interpretImage(x, async () => reply)).rejects.toThrow()
  }
})

test('秋游的水壶和雨伞不构成涉水证据，明确的戏水活动保留线索', async () => {
  for (const [extra, wet] of [
    ['带水壶和雨伞', false],
    ['有戏水项目', true]
  ] as const) {
    const reply = structuredClone(raw)
    reply.transcript += '。' + extra
    const p = { ...reply.proposals[0], hints: [{ index: 0, kind: 'wet' }] }
    const result = await interpretImage(input('ref'), async () => ({ ...reply, proposals: [p] }))
    expect(result.proposals[0]).toMatchObject({ hints: wet ? p.hints : [] })
  }
})
test('图片和补充文字合并一次，补充的事实必须引用本轮文字', async () => {
  const x = { ...input('ref'), caption: '再带遮阳帽' }
  const reply = structuredClone(raw)
  const p = reply.proposals[0]
  const extra = { kind: 'item', title: '带遮阳帽', evidence: [{ segmentId: '1', quote: '再带遮阳帽' }] }
  const call = vi.fn(async () => ({ ...reply, proposals: [{ ...p, facts: [...p.facts, extra] }] }))
  const result = await interpretImage(x, call)
  expect(call).toHaveBeenCalledOnce()
  expect(result.proposals[0]).toMatchObject({ facts: [{ title: '集合' }, { title: '带遮阳帽' }] })
  await expect(interpretImage({ ...x, caption: '别的内容' }, call)).rejects.toThrow()
})

test('语音登记与图片、旧上传隔离，验证解码、时长、预算和重放，失败清理', async () => {
  const { db, docs, now, advance, rollback } = setup()
  const files = uploads(db, now)
  const old = await files.prepare('a')
  expect(await files.take('a', old.uploadId)).toMatchObject({ started: true })
  // 16 kHz 单声道 32 kbps 静音帧
  const audio = (n: number) =>
    Buffer.concat(
      Array.from({ length: n }, () =>
        Buffer.concat([Buffer.from('fff348c4000000034800000000', 'hex'), Buffer.alloc(131, 85)])
      )
    ).toString('base64')
  const prepare = async (n: number) => ({
    ...(await files.prepare('a', 'voice', 'voice')),
    operationId: 'record',
    partId: 'voice',
    attempt: 1,
    format: 'mp3',
    audioBase64: audio(n)
  })
  const { transcribe } = await import('../../cloudfunctions/parse-notice/voice')
  const send = vi.fn(async () => ({ Result: '明天带伞' }))
  const params = await prepare(30)
  await expect(transcribe(db, 'b', params, budget, send, now)).rejects.toThrow()
  await expect(files.take('a', params.uploadId)).rejects.toThrow()
  await expect(
    transcribe(db, 'a', { ...(await prepare(1)), audioBase64: png }, budget, send, now)
  ).rejects.toThrow()
  await expect(transcribe(db, 'a', await prepare(420), budget, send, now)).rejects.toThrow()
  expect(send).not.toHaveBeenCalled()
  expect(await transcribe(db, 'a', params, budget, send, now)).toEqual({ partId: 'voice', text: '明天带伞' })
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({ DataLen: 4320, SourceType: 1, VoiceFormat: 'mp3' })
  )
  await expect(transcribe(db, 'a', params, budget, send, now)).rejects.toThrow('CHECK_STATUS')
  await expect(
    transcribe(db, 'a', { ...(await prepare(4)), operationId: 'next' }, budget, send, now)
  ).rejects.toThrow('MANUAL_AVAILABLE')
  expect(send).toHaveBeenCalledOnce()
  expect(JSON.stringify(docs())).not.toMatch(/明天带伞|\/\/NI/)
  advance(300001)
  rollback()
  await files.sweep()
  await files.sweep()
  expect(docs().filter((x) => x.kind === 'upload')).toHaveLength(0)
})
