import * as v from 'valibot'
import { id, calendarDay, version } from './common'
import { minute, noticeSchema } from './notice'
import type { Command } from './commands'
import type { Suggestion } from './preparation'
const area = v.pipe(v.string(), v.regex(/^[1-9]\d{5}$/))
const minutes = v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(1440)))
export const tripSchema = v.strictObject({
  area: v.optional(area),
  origin: v.optional(area),
  date: v.optional(calendarDay),
  endTime: v.optional(minute),
  minutes: v.optional(v.strictObject({ travel: minutes, buffer: minutes, ready: minutes }))
})
export type Trip = v.InferOutput<typeof tripSchema>
export type Forecast = {
  source: '腾讯位置服务'
  updatedAt: number
  area: string
  date: string
  precision: 'day' | 'hour'
  weather: string
  night?: string
  hour?: number
  temperature?: number
  high?: number
  dress?: string
  uv?: string
}
export type Travel = {
  reviewRef?: string
  trip: Trip
  revision: number
  decisions: Suggestion[]
  weather: 'available' | 'unavailable' | 'skipped'
  evidence: Pick<Forecast, 'source' | 'area' | 'date' | 'updatedAt' | 'precision'>[]
  conflicts: string[]
  late?: boolean
}
const family = { familyId: id }
const options = { ...family, trip: tripSchema, caregiverId: v.optional(id), childId: v.optional(id) }
export const tripInputs = {
  'preparation.travel': v.union([
    v.strictObject({ ...options, notice: noticeSchema }),
    v.strictObject({ ...options, copyId: id }),
    v.strictObject({ ...options, taskId: id })
  ]),
  'preparation.confirmTrip': v.strictObject({
    ...family,
    taskId: id,
    expectedVersion: version,
    operationId: id,
    reviewRef: id
  }),
  'preparation.defaults': v.strictObject(family),
  'preparation.saveDefaults': v.strictObject({
    ...family,
    operationId: id,
    expectedVersion: version,
    trip: v.nullable(tripSchema)
  })
}
type Args<K extends keyof typeof tripInputs> = v.InferOutput<(typeof tripInputs)[K]>
declare module './commands' {
  interface Commands {
    'preparation.travel': Command<Args<'preparation.travel'>, Travel>
    'preparation.confirmTrip': Command<Args<'preparation.confirmTrip'>, void>
    'preparation.defaults': Command<Args<'preparation.defaults'>, { revision: number; trip?: Trip }>
    'preparation.saveDefaults': Command<Args<'preparation.saveDefaults'>, void>
  }
}
