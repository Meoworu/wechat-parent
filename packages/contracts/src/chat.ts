import * as v from 'valibot'
import { calendarDay, id, version } from './common'
import { factFields, minute, noConflict } from './notice'
import { hintSchema } from './preparation'

const token = v.pipe(id, v.maxLength(100))
const short = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1),
  v.maxLength(120),
  v.check((s) => !/(?:https?:|wxfile:|www\.)/i.test(s))
)
const ref = { operationId: token, partId: token }
export const recognitionQuery = v.strictObject({ ...ref, kind: v.picklist(['text', 'image', 'voice']) })
export type RecognitionQuery = v.InferOutput<typeof recognitionQuery>
export type RecognitionStatus = 'running' | 'completed' | 'failed' | 'unknown'
const segment = v.strictObject({
  segmentId: token,
  text: v.pipe(
    v.string(),
    v.maxLength(6000),
    v.check((s) => !!s.trim())
  )
})
export const chatInput = v.pipe(
  v.strictObject({
    ...ref,
    kind: v.literal('text'),
    attempt: v.pipe(version, v.minValue(1)),
    date: calendarDay,
    timezone: v.literal('Asia/Shanghai'),
    segments: v.pipe(v.array(segment), v.minLength(1), v.maxLength(32))
  }),
  v.check(
    ({ segments: s }) =>
      new Set(s.map((x) => x.segmentId)).size === s.length && s.reduce((n, x) => n + x.text.length, 0) <= 6000
  )
)
export type ChatInput = v.InferOutput<typeof chatInput>

export const voiceInput = v.strictObject({
  ...ref,
  attempt: v.pipe(version, v.minValue(1)),
  uploadId: token,
  format: v.literal('mp3'),
  audioBase64: v.pipe(v.string(), v.minLength(12), v.maxLength(86000))
})
export type VoiceInput = v.InferOutput<typeof voiceInput>
export const mediaRegistration = v.strictObject({ mediaKind: v.picklist(['image', 'voice']), partId: token })
export const imageRegistration = v.strictObject({ mediaKind: v.literal('image'), partId: token })
export const imageInput = v.strictObject({
  ...ref,
  kind: v.literal('image'),
  attempt: v.pipe(version, v.minValue(1)),
  date: calendarDay,
  timezone: v.literal('Asia/Shanghai'),
  uploadId: token,
  imageBase64: v.pipe(v.string(), v.minLength(12), v.maxLength(86000)),
  caption: v.optional(v.pipe(v.string(), v.maxLength(6000)))
})
export type ImageInput = v.InferOutput<typeof imageInput>

const evidence = v.pipe(
  v.array(
    v.pipe(
      v.strictObject({ segmentId: token, start: version, end: version }),
      v.check((e) => e.start < e.end)
    )
  ),
  v.minLength(1),
  v.maxLength(32)
)
const fact = v.pipe(
  v.strictObject({ ...factFields, title: short, place: v.optional(short), evidence }),
  v.check((x) => noConflict(x) && (!x.candidates || new Set(x.candidates).size === x.candidates.length))
)
const rowKind = factFields.kind
const cardKind = v.picklist(['home', 'list', 'help', 'activity'])
export type CardKind = v.InferOutput<typeof cardKind>
const change = v.variant('field', [
  v.strictObject({
    action: v.literal('set'),
    field: v.literal('minutes'),
    value: v.pipe(
      v.number(),
      v.integer(),
      v.minValue(-1440),
      v.maxValue(1440),
      v.check((n) => n !== 0)
    ),
    rowKind
  }),
  v.strictObject({ action: v.literal('set'), field: v.literal('kind'), value: cardKind }),
  v.strictObject({ action: v.literal('set'), field: v.literal('time'), value: minute, rowKind }),
  v.strictObject({ action: v.literal('set'), field: v.literal('date'), value: calendarDay, rowKind }),
  v.strictObject({ action: v.literal('set'), field: v.literal('place'), value: short, rowKind }),
  v.strictObject({
    action: v.picklist(['add', 'remove']),
    field: v.literal('item'),
    value: short,
    rowKind: v.literal('item')
  })
])
const proposal = v.variant('op', [
  v.strictObject({
    op: v.literal('create'),
    kind: cardKind,
    title: v.pipe(short, v.maxLength(80)),
    facts: v.pipe(v.array(fact), v.minLength(1), v.maxLength(30)),
    hints: v.pipe(v.array(hintSchema), v.maxLength(30)),
    evidence
  }),
  v.strictObject({
    op: v.literal('amend'),
    selector: v.optional(short),
    changes: v.pipe(v.array(change), v.minLength(1), v.maxLength(30)),
    evidence
  }),
  v.strictObject({
    op: v.literal('query'),
    topic: v.picklist(['attendance', 'claims', 'help', 'schedule']),
    selector: v.optional(short),
    evidence
  }),
  v.strictObject({
    op: v.literal('clarify'),
    reason: v.picklist(['ambiguous', 'missing', 'conflict', 'empty']),
    evidence
  })
])
export const chatModel = v.strictObject({
  proposals: v.pipe(v.array(proposal), v.minLength(1), v.maxLength(8))
})
export const chatReply = v.strictObject({ ...ref, ...chatModel.entries })
export type ChatReply = v.InferOutput<typeof chatReply>
export type Proposal = ChatReply['proposals'][number]
export type Evidence = Proposal['evidence']
export type PartState =
  'queued' | 'processing' | 'applied' | 'needsChoice' | 'failed' | 'unknown' | 'discarded'
export type Part = {
  partId: string
  operationId: string
  order: number
  kind: 'text' | 'image'
  attempt: number
  status: PartState
  text: string
}
export type Turn = {
  turnId: string
  seq: number
  state: PartState
  quotedCardId?: string
  baseEditRev: Readonly<Record<string, number>>
  parts: Part[]
}

// 模型只提议用途。没有相应的明确协作表达就按自用处理。
export function intentOf(text: string): CardKind {
  const positive = text
    .replace(/不(?:在群里?)?统计人数/g, '')
    .split(/[，,。；！]/)
    .filter(
      (s) => !/(?:不想|不需|不用|不必|不要|不约|不发|别发|别约|无需|仅我家|自己一家|自己去|自己记)/.test(s)
    )
    .join('，')
  if (/代接|代送|替我|帮我(?:接|送|取|领|还)|帮忙|代办|接手|代我|临时帮/.test(positive)) return 'help'
  if (
    /约(?:上|朋友|人|同|几|大家|邻|球)|叫上|叫朋友|邀请|组织|发起|征集|同行|来不来|几大几小|出席|谁有空|哪几家|多少人来|统计人数|团体活动|活动邀请/.test(
      positive
    )
  )
    return 'activity'
  if (
    /老师|各家|全班|家长(?!会)|班群|群公告|分发|领取|群里能领|复制回|公共清单|共享清单|发布任务|同学们/.test(
      positive
    )
  )
    return 'list'
  return 'home'
}
export function questionOf(text: string): Extract<Proposal, { op: 'query' }>['topic'] | undefined {
  if (
    /几人参加|几个人去|多少人参加|谁(?:来|报名)了|报名了几|报名人数|有几个人报名|多少人报名|几个人参加|报名情况/.test(
      text
    )
  )
    return 'attendance'
  if (/谁领|几家领|谁加到|多少家领|领取情况|领取了几家/.test(text)) return 'claims'
  if (/谁接手了|有人接手|谁响应|有人响应|谁来帮忙了/.test(text)) return 'help'
  if (/有什么安排|有哪些待办|什么日程|谁负责[？?]?$|还有几件事|几点集合[？?]?$/.test(text)) return 'schedule'
}
