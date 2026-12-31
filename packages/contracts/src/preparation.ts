import { tripInputs, tripSchema } from './trip'
import * as v from 'valibot'
import { id, version, calendarDay } from './common'
import { noticeSchema, noticeRequest, minute } from './notice'
import type { Command } from './commands'

export const scenes = ['outing', 'swimming', 'meeting', 'sports', 'exam', 'other'] as const
export const actions = [
  'bag',
  'water',
  'gear',
  'sun',
  'return',
  'swimsuit',
  'goggles',
  'towel',
  'change',
  'dry',
  'care',
  'questions',
  'calendar',
  'shoes',
  'study',
  'sleep',
  'stationery',
  'papers',
  'break',
  'protect',
  'pack',
  'clean',
  'leave',
  'wake',
  'rain',
  'coat'
] as const
export const phaseNames = { before: '活动前', departure: '出门前', during: '活动中', after: '回家后' }
const short = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(80))
const scene = v.picklist(scenes),
  action = v.picklist(actions)
export const hintSchema = v.strictObject({
  index: version,
  kind: v.picklist([
    'outdoor',
    'indoor',
    'wet',
    'exertion',
    'early',
    'provided',
    'forbidden',
    'fragile',
    'messy',
    'writing',
    'overnight'
  ]),
  subject: v.optional(short)
})
export type Hint = v.InferOutput<typeof hintSchema>
export const activitiesSchema = v.strictObject({
  activities: v.pipe(
    v.array(
      v.strictObject({
        notice: noticeSchema,
        hints: v.array(hintSchema)
      })
    ),
    v.minLength(1),
    v.maxLength(8)
  )
})
export type Activity = v.InferOutput<typeof activitiesSchema>['activities'][number]
const suggestion = v.strictObject({
  actionKey: id,
  action,
  phase: v.picklist(['before', 'departure', 'during', 'after']),
  title: short,
  reason: short,
  date: v.optional(calendarDay),
  time: v.optional(minute),
  state: v.picklist(['kept', 'edited', 'ignored', 'removed'])
})
export type Suggestion = v.InferOutput<typeof suggestion>
export const preparationSchema = v.strictObject({
  trip: v.optional(tripSchema),
  tripReview: v.optional(id),
  version: v.pipe(version, v.minValue(1)),
  revision: version,
  childId: v.optional(id),
  scene,
  decisions: v.pipe(
    v.array(suggestion),
    v.maxLength(24),
    v.check((d) => new Set(d.map((i) => i.actionKey)).size === d.length)
  )
})
export type PreparationDraft = v.InferOutput<typeof preparationSchema>
export type Preparation = Omit<PreparationDraft, 'decisions'> & {
  anchor: string
  state: 'active' | 'cancelled'
  decisions: (Suggestion & { taskId?: string })[]
}
const family = { familyId: id },
  write = { ...family, expectedVersion: version, operationId: id }
const preference = { childId: id, scene, action, title: short }
const preferenceSchema = v.strictObject(preference)
export type Preference = v.InferOutput<typeof preferenceSchema>
import { followInputs } from './followup'
import { changeInputs } from './change'
export const preparationInputs = {
  ...followInputs,
  ...changeInputs,
  ...tripInputs,
  'preparation.preview': v.union([
    v.strictObject({
      ...family,
      notice: noticeSchema,
      hints: v.optional(v.array(hintSchema)),
      childId: v.optional(id)
    }),
    v.strictObject({ ...family, sourceId: id, childId: v.optional(id) }),
    v.strictObject({ ...family, copyId: id, childId: v.optional(id) })
  ]),
  'preparation.preference': v.strictObject({ ...write, ...preference, title: v.nullable(short) }),
  'preparation.apply': v.strictObject({ ...write, copyId: id, preparation: preparationSchema })
}
type Args<K extends keyof typeof preparationInputs> = v.InferOutput<(typeof preparationInputs)[K]>
declare module './commands' {
  interface Commands {
    'notice.parseActivities': Command<
      v.InferOutput<typeof noticeRequest>,
      v.InferOutput<typeof activitiesSchema>
    >
    'preparation.preview': Command<
      Args<'preparation.preview'>,
      PreparationDraft & { resume?: Args<'preparation.apply'> }
    >
    'preparation.preference': Command<Args<'preparation.preference'>, void>
    'preparation.apply': Command<
      Args<'preparation.apply'>,
      { state: 'creating' | 'ready'; copyId: string; alreadyClaimed: boolean }
    >
  }
}
export const retained = (s: Suggestion) => s.state === 'kept' || s.state === 'edited'
export const privateId = (d: Suggestion) => 'prep_' + d.actionKey
export function privateRows(p?: PreparationDraft) {
  return (p?.decisions ?? []).filter(retained).map((d) => ({
    itemId: privateId(d),
    kind: 'item' as const,
    scope: 'home' as const,
    title: d.title,
    date: d.date,
    time: d.time
  }))
}
