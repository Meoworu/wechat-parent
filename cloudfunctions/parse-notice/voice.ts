import { ensure, type Database } from '../family/core/cloudbase'
import { guarded } from './guard'
import type { VoiceInput } from '@orange/contracts'

type Speech = { SourceType: 1; VoiceFormat: 'mp3'; EngSerViceType: '16k_zh'; Data: string; DataLen: number }
type Send = (p: Speech) => Promise<{ Result?: string }>
async function validate({ audioBase64 }: VoiceInput) {
  const bytes = Buffer.from(audioBase64, 'base64')
  ensure(bytes.byteLength <= 64500 && bytes.toString('base64') === audioBase64, 'INVALID_INPUT')
  // 仅接受录音器约定的 MPEG-2 Layer III、单声道 16 kHz 32 kbps，逐帧排除尾部拼接。
  let start = 0
  if (bytes.toString('ascii', 0, 3) === 'ID3') {
    const size = bytes.subarray(6, 10)
    ensure(size.length === 4 && size.every((n) => n < 128), 'INVALID_INPUT')
    start = 10 + size.reduce((a, b) => 128 * a + b, 0)
  }
  for (let p = start; p < bytes.length; p += 144)
    ensure(
      p + 144 <= bytes.length &&
        bytes[p] === 255 &&
        (bytes[p + 1] & 254) === 242 &&
        (bytes[p + 2] & 254) === 72 &&
        (bytes[p + 3] & 192) === 192,
      'INVALID_INPUT'
    )
  ensure(start < bytes.length && bytes.length - start <= 416 * 144, 'INVALID_INPUT')
  const { MPEGDecoder } = await import('mpg123-decoder')
  const decoder = new MPEGDecoder()
  try {
    await decoder.ready
    const decoded = decoder.decode(bytes.subarray(start))
    ensure(
      !decoded.errors.length &&
        decoded.sampleRate === 16000 &&
        decoded.samplesDecoded > 0 &&
        decoded.samplesDecoded <= 240000,
      'INVALID_INPUT'
    )
  } finally {
    decoder.free()
    bytes.fill(0)
  }
}
export function transcribe(
  db: Database,
  actor: string,
  raw: unknown,
  budget: { total: number; personal: number },
  send: Send,
  now = Date.now
) {
  return guarded(
    db,
    actor,
    raw,
    budget,
    async (x) => {
      ensure(x.kind === 'voice', 'INVALID_INPUT')
      const reply = await send({
        SourceType: 1,
        VoiceFormat: 'mp3',
        EngSerViceType: '16k_zh',
        Data: x.audioBase64,
        DataLen: Buffer.byteLength(x.audioBase64, 'base64')
      })
      const text = reply.Result?.trim()
      ensure(text && text.length <= 6000, 'MANUAL_AVAILABLE')
      return { partId: x.partId, text }
    },
    now,
    validate
  )
}
export function voiceService() {
  const env = process.env
  const total = Number(env.ORANGE_VOICE_TOTAL),
    personal = Number(env.ORANGE_VOICE_PERSONAL)
  const secretId = env.TENCENTCLOUD_SECRETID,
    secretKey = env.TENCENTCLOUD_SECRETKEY,
    token = env.TENCENTCLOUD_SESSIONTOKEN
  ensure(
    env.ORANGE_CHAT !== 'off' &&
      env.ORANGE_VOICE === 'approved' &&
      secretId &&
      secretKey &&
      token &&
      Number.isSafeInteger(total) &&
      total > 0 &&
      Number.isSafeInteger(personal) &&
      personal > 0,
    'UNAVAILABLE'
  )
  const send: Send = async (data) => {
    const { asr } = await import('tencentcloud-sdk-nodejs-asr')
    const client = new asr.v20190614.Client({
      credential: { secretId, secretKey, token },
      region: '',
      profile: { httpProfile: { reqTimeout: 20 } }
    })
    return client.SentenceRecognition(data)
  }
  return { budget: { total, personal }, send }
}
