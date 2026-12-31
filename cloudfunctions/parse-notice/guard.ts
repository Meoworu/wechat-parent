import {
  chatInput,
  imageInput,
  voiceInput,
  type VoiceInput,
  type ImageInput,
  recognitionQuery,
  safeParse,
  CommandError,
  type ChatInput,
  type RecognitionStatus
} from '@orange/contracts'
import { environment, ensure, key, DuplicateKey, type Database } from '../family/core/cloudbase'

import { imageContent } from './notice'
import { cleanup, type Upload } from '../maintenance/uploads'

type Budget = { total: number; personal: number }
type Guard = {
  id: string
  actorId: string
  action: 'chat.interpret' | 'chat.transcribe'
  operationId: string
  partId: string
  attempt: number
  channel?: 'image' | 'text' | 'voice'
  kind: 'parse'
  state: 'pending'
  startedAt: number
  due: number
  outcome: RecognitionStatus
}
type Window = {
  id: string
  kind: 'chatUsage'
  state: 'pending'
  environment: string
  actorId: string
  channel: 'text' | 'image' | 'voice'
  window: number
  reserved: number
  used: number
  limit: number
  due: number
}
const day = 86400000
const guardKey = (actor: string, op: string) => key('chatParse', actor, op)
export async function status(
  db: Database,
  actor: string,
  raw: unknown,
  now = Date.now
): Promise<RecognitionStatus> {
  const q = safeParse(recognitionQuery, raw)
  ensure(q.success, 'INVALID_INPUT')
  const row = await db.run((tx) => tx.get<Guard>(guardKey(actor, q.output.operationId)))
  if (
    !row ||
    row.actorId !== actor ||
    row.partId !== q.output.partId ||
    (row.channel ?? 'text') !== q.output.kind ||
    row.due <= now() ||
    (row.outcome === 'running' && now() - row.startedAt >= 55000)
  )
    return 'unknown'
  return row.outcome
}
export async function recognize<T>(
  db: Database,
  actor: string,
  raw: unknown,
  budget: Budget,
  call: (x: ChatInput | ImageInput) => Promise<T>,
  now = Date.now
) {
  return guarded(
    db,
    actor,
    raw,
    budget,
    (x) => {
      ensure(x.kind !== 'voice', 'INVALID_INPUT')
      return call(x)
    },
    now
  )
}
export async function guarded<T>(
  db: Database,
  actor: string,
  raw: unknown,
  budget: Budget,
  call: (x: ChatInput | ImageInput | (VoiceInput & { kind: 'voice' })) => Promise<T>,
  now: () => number,
  voice?: (x: VoiceInput) => Promise<void>
) {
  const photo = voice
    ? raw && typeof raw === 'object'
      ? raw
      : undefined
    : raw && typeof raw === 'object' && 'kind' in raw && raw.kind === 'image'
      ? raw
      : undefined
  const discard = async () => {
    // 即使图片损坏或请求过大，也只移除本人当前片段登记。删除失败由维护作业回收。
    if (!photo || !('uploadId' in photo) || !('partId' in photo)) return
    const id = safeParse(imageInput.entries.uploadId, photo.uploadId)
    if (!id.success) return
    const ticket = key('upload', id.output)
    await cleanup(() =>
      db.run(async (tx) => {
        const item = await tx.get<Upload>(ticket)
        if (
          item?.actorId === actor &&
          item.mediaKind === (voice ? 'voice' : 'image') &&
          item.partId === photo.partId
        )
          await tx.remove(ticket)
      })
    )
  }
  const action = voice ? 'chat.transcribe' : 'chat.interpret'
  const parsed = voice
    ? safeParse(voiceInput, raw)
    : photo
      ? safeParse(imageInput, photo)
      : safeParse(chatInput, raw)
  if (!parsed.success || !actor || Buffer.byteLength(JSON.stringify({ action, input: raw })) > 90000) {
    await discard()
    throw new CommandError('INVALID_INPUT')
  }
  const x = 'audioBase64' in parsed.output ? { ...parsed.output, kind: 'voice' as const } : parsed.output,
    { operationId, partId, attempt } = x
  const id = guardKey(actor, operationId),
    startedAt = now(),
    window = Math.floor((startedAt + 28800000) / day)
  const guard: Guard = {
    id,
    actorId: actor,
    operationId,
    partId,
    attempt,
    action,
    channel: x.kind,
    startedAt,
    due: startedAt + day,
    kind: 'parse',
    state: 'pending',
    outcome: 'running'
  }
  const windows = ['*', actor].map((actorId, i) => ({
    id: key('chatUsage', environment, actorId, x.kind, String(window)),
    actorId,
    limit: i ? budget.personal : budget.total
  }))
  // 先锁环境窗，再锁个人窗。首次并发创建依靠唯一键裁决，冲突只重做预留。
  const ticket = x.kind !== 'text' ? key('upload', x.uploadId) : undefined
  const reserve = () =>
    db.run(async (tx) => {
      const prior = await tx.get<Guard>(id)
      if (prior) {
        ensure(
          (prior.channel ?? 'text') === x.kind && prior.partId === partId && prior.attempt === attempt,
          'IDEMPOTENCY_CONFLICT'
        )
        throw new CommandError('CHECK_STATUS')
      }
      if (ticket && x.kind !== 'text') {
        const item = await tx.get<Upload>(ticket)
        ensure(
          item &&
            item.actorId === actor &&
            item.mediaKind === x.kind &&
            item.partId === partId &&
            !item.started &&
            item.due > now()
        )
        if (x.kind === 'image') imageContent(x.imageBase64)
        else {
          ensure(voice, 'INVALID_INPUT')
          await voice(x)
        }
        await tx.remove(ticket)
      }
      for (const spec of windows) {
        ensure(Number.isSafeInteger(spec.limit) && spec.limit > 0, 'MANUAL_AVAILABLE')
        await tx.lockUsage?.(spec.id)
        const old = await tx.get<Window>(spec.id)
        const row: Window = old ?? {
          ...spec,
          kind: 'chatUsage',
          state: 'pending',
          environment,
          channel: x.kind,
          window,
          due: (window + 1) * day - 28800000,
          reserved: 0,
          used: 0
        }
        ensure(row.used + row.reserved < spec.limit, 'MANUAL_AVAILABLE')
        row.limit = spec.limit
        row.reserved++
        if (old) await tx.put(row.id, row)
        else await tx.insert(row.id, row)
      }
      await tx.insert(id, guard)
    })
  try {
    try {
      await reserve()
    } catch (e) {
      if (!(e instanceof DuplicateKey)) throw e
      await reserve()
    }
  } catch (e) {
    await discard()
    throw e
  }
  try {
    const data = await call(x)
    guard.outcome = 'completed'
    return data
  } catch (e) {
    guard.outcome = e instanceof CommandError ? 'failed' : 'unknown'
    throw new CommandError(guard.outcome === 'unknown' ? 'CHECK_STATUS' : 'MANUAL_AVAILABLE')
  } finally {
    // 计量按尝试次数，丢包、失败或进程中止均不返还额度。
    await db.run(async (tx) => {
      for (const { id } of windows) {
        await tx.lockUsage?.(id)
        const row = await tx.get<Window>(id)
        if (row) await tx.put(id, { ...row, reserved: row.reserved - 1, used: row.used + 1 })
      }
      await tx.put(id, guard)
    })
  }
}
