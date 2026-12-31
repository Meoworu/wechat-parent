import {
  chatReply,
  CommandError,
  safeParse,
  type ChatInput,
  type ImageInput,
  type ChatReply,
  type RecognitionQuery,
  type RecognitionStatus
} from '@orange/contracts'
import { newId } from '../write'
function checkSize(input: object) {
  if (encodeURIComponent(JSON.stringify(input)).replace(/%[0-9A-F]{2}/g, 'x').length > 90000)
    throw new CommandError('INVALID_INPUT')
}
type Screenshot = Omit<ImageInput, 'uploadId'>
export interface Recognition {
  voiceAvailable?(): Promise<boolean>
  transcribe?(base64: string, current: () => boolean): Promise<string>
  image?(x: Screenshot, current: () => boolean): Promise<ChatReply>
  interpret(x: ChatInput): Promise<ChatReply>
  status(q: RecognitionQuery): Promise<RecognitionStatus>
}
export function cloudRecognition(
  invoke: <T>(name: string, action: string, input: object) => Promise<T>
): Recognition {
  return {
    voiceAvailable: () => invoke('orangeParse', 'chat.voiceAvailable', {}),
    async transcribe(audioBase64, current) {
      if (!current()) throw new CommandError('FORBIDDEN')
      const partId = newId(),
        operationId = newId()
      const data = { operationId, partId, format: 'mp3', attempt: 1, audioBase64 }
      checkSize(data)
      const { uploadId } = await invoke<{ uploadId: string }>('orangeParse', 'upload.prepare', {
        mediaKind: 'voice',
        partId
      })
      if (!current()) throw new CommandError('FORBIDDEN')
      try {
        const res = await invoke<{ partId: string; text: string }>('orangeParse', 'chat.transcribe', {
          ...data,
          uploadId
        })
        if (!current() || res.partId !== partId || !res.text.trim() || res.text.length > 6000)
          throw new CommandError('MANUAL_AVAILABLE')
        return res.text
      } catch (e) {
        if (current() && e instanceof CommandError && e.code === 'CHECK_STATUS')
          await invoke('orangeParse', 'chat.recognitionStatus', { operationId, partId, kind: 'voice' }).catch(
            () => {}
          )
        throw e
      }
    },
    async image(x, current) {
      checkSize(x)
      if (!current()) throw new CommandError('FORBIDDEN')
      const { uploadId } = await invoke<{ uploadId: string }>('orangeParse', 'upload.prepare', {
        mediaKind: 'image',
        partId: x.partId
      })
      if (!current()) throw new CommandError('FORBIDDEN')
      return invoke<ChatReply>('orangeParse', 'chat.interpret', { ...x, uploadId })
    },
    interpret: async (x) => {
      checkSize(x)
      return invoke('orangeParse', 'chat.interpret', x)
    },
    status: (q) => invoke('orangeParse', 'chat.recognitionStatus', q)
  }
}
export async function request(
  adapter: Recognition,
  x: ChatInput | Screenshot,
  ms = 58000,
  current = () => true
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    let expired = false
    const raw = await Promise.race([
      x.kind === 'text' ? adapter.interpret(x) : adapter.image?.(x, () => !expired && current()),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          expired = true
          reject(new CommandError('CHECK_STATUS'))
        }, ms)
      })
    ])
    const r = safeParse(chatReply, raw)
    if (!r.success || r.output.operationId !== x.operationId || r.output.partId !== x.partId)
      throw new CommandError('MANUAL_AVAILABLE')
    return r.output
  } finally {
    clearTimeout(timer)
  }
}
export function localRecognition(actor: () => string, interpret: Recognition['interpret']): Recognition {
  const states = new Map<string, RecognitionStatus>()
  const key = (x: RecognitionQuery) => [actor(), x.operationId, x.partId].join(':')
  return {
    status: async (q) => states.get(key(q)) ?? 'unknown',
    async interpret(x) {
      const id = key(x)
      if (states.has(id)) throw new CommandError('CHECK_STATUS')
      states.set(id, 'running')
      try {
        const reply = await interpret(x)
        states.set(id, 'completed')
        return reply
      } catch (e) {
        states.set(id, 'failed')
        throw e
      }
    }
  }
}
