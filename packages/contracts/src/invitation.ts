import * as v from 'valibot'
import { calendarDay, id, version } from './common'
import { minute } from './notice'
import type { Command } from './commands'
const label = (n: number) => v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(n))
export const publicFields = v.strictObject({
  title: label(80),
  date: calendarDay,
  time: minute,
  place: label(120),
  hostAlias: label(16),
  description: v.optional(label(300))
})
export type PublicFields = v.InferOutput<typeof publicFields>
export type ActivityStatus = 'open' | 'closed' | 'cancelled'
export type ResponseChoice = 'yes' | 'no'
export type MyResponse = {
  alias: string
  choice: ResponseChoice
  adults: number
  children: number
  responseVersion: number
  arrangementRevision: number
  confirmed?: Pick<PublicFields, 'date' | 'time' | 'place'>
  pending: boolean
}
export type ActivityOpen = {
  activityId: string
  detail: PublicFields
  status: ActivityStatus
  total: number | null
  version: number
  arrangementRevision: number
  myResponse?: MyResponse
  allowedActions: string[]
}
const who = { ref: id },
  op = { operationId: id },
  rev = { expectedVersion: version },
  family = { familyId: id },
  review = { reviewRef: id }
const modify = { activityId: id, ...rev, familyId: v.optional(id) }
const reply = { ...who, ...op, arrangementRevision: version, expectedResponseVersion: version }
const link = { ...reply, expectedLinkVersion: version }
const join = {
  ...link,
  version,
  expectedTargetVersion: version,
  intent: v.picklist(['join', 'update']),
  reviewRef: v.optional(id),
  decisions: v.optional(v.picklist(['keep', 'apply']))
}
const target = <T extends v.ObjectEntries>(fields: T) =>
  v.union([
    v.strictObject({ ...fields, targetKind: v.literal('personal') }),
    v.strictObject({ ...fields, targetKind: v.literal('family'), ...family })
  ])
const query = { originalOperationId: v.optional(id) }
const group = v.picklist(['confirmed', 'declined', 'pending'])
const cursor = v.optional(id)
export type Sharing = { list: boolean; activity: boolean; help: boolean }
export const invitationInputs = {
  'sharing.capabilities': v.strictObject({}),
  'activity.preview': v.strictObject({ ...family, ...op, taskId: id, taskVersion: version, publicFields }),
  'activity.publish': v.strictObject({ ...family, ...op, ...rev, previewRef: id }),
  'activity.status': v.union([
    v.strictObject({ ...family, taskId: id, ...query }),
    v.strictObject({ activityId: id, ...query }),
    v.strictObject({ ...who, ...query }),
    target({ ...who, ...query, review: v.optional(v.boolean()) })
  ]),
  'activity.mine': v.strictObject({
    cursor,
    section: v.optional(v.picklist(['personal', 'hosted', 'replied']))
  }),
  'activity.reply': v.pipe(
    v.strictObject({
      ...reply,
      alias: label(16),
      choice: v.picklist(['yes', 'no']),
      adults: v.optional(version),
      children: v.optional(version)
    }),
    v.check((x) =>
      x.choice === 'yes'
        ? !!x.adults && x.children !== undefined && Number.isSafeInteger(x.adults + x.children)
        : !x.adults && !x.children
    )
  ),
  'activity.summary': v.strictObject({
    activityId: id,
    cursor,
    group: v.optional(group),
    knownStatsToken: v.optional(id)
  }),
  'activity.changePreview': v.union([
    v.strictObject({ ...modify, intent: v.literal('change'), publicFields }),
    v.strictObject({ ...modify, intent: v.literal('cancel') })
  ]),
  'activity.confirmChange': v.strictObject({
    ...modify,
    ...op,
    ...review,
    decisions: v.optional(v.picklist(['apply', 'keep']))
  }),
  'activity.cancel': v.strictObject({ ...modify, ...op, ...review }),
  'activity.join': target(join),
  'activity.unlink': target(link),
  'activity.open': v.strictObject({ ref: id })
}
type Args<K extends keyof typeof invitationInputs> = v.InferOutput<(typeof invitationInputs)[K]>
export type ActivityVersion = {
  activityId: string
  ref: string
  version: number
  arrangementRevision: number
  status: ActivityStatus
}
export type ActivityMine = ActivityVersion & {
  detail: PublicFields
  host: boolean
  myResponse?: MyResponse
  personalId?: string
  adopted?: PublicFields
  joined?: boolean
}
export type ActivityState = Partial<ActivityMine> & {
  organizerFamilyId?: string
  recorded?: boolean
  previewRef?: string
  taskId?: string
  targetVersion?: number
  linkVersion?: number
  reviewRef?: string
  outdated?: boolean
  conflict?: boolean
}
export type ActivityPreview = {
  previewRef: string
  version: number
  detail: PublicFields
  card: { title: string; date: string; time: string }
  due: number
}
export type ActivityReview = {
  reviewRef: string
  before: PublicFields
  after?: PublicFields
  pending: number
  sync: boolean
  important: boolean
  conflict: boolean
  due: number
}
export type ActivityCounts = {
  confirmed: number
  adults: number
  children: number
  pending: number
  declined: number
}
export type ActivitySummary = {
  status: ActivityStatus
  counts: ActivityCounts
  total: number | null
  joinedFamilyCount: number
  statsRevision: number
  statsToken: string
  nextCursor?: string
  rows: {
    ordinal: number
    alias: string
    group: v.InferOutput<typeof group>
    adults: number
    children: number
    joinedFamily: boolean
  }[]
}
declare module './commands' {
  interface Commands {
    'sharing.capabilities': Command<Args<'sharing.capabilities'>, Sharing>
    'activity.preview': Command<Args<'activity.preview'>, ActivityPreview>
    'activity.publish': Command<Args<'activity.publish'>, ActivityVersion>
    'activity.status': Command<Args<'activity.status'>, ActivityState>
    'activity.mine': Command<Args<'activity.mine'>, { rows: ActivityMine[]; nextCursor?: string }>
    'activity.reply': Command<Args<'activity.reply'>, ActivityOpen>
    'activity.summary': Command<Args<'activity.summary'>, ActivitySummary>
    'activity.changePreview': Command<Args<'activity.changePreview'>, ActivityReview>
    'activity.confirmChange': Command<Args<'activity.confirmChange'>, ActivityVersion>
    'activity.cancel': Command<Args<'activity.cancel'>, ActivityVersion>
    'activity.join': Command<Args<'activity.join'>, ActivityState>
    'activity.unlink': Command<Args<'activity.unlink'>, ActivityState>
    'activity.open': Command<Args<'activity.open'>, ActivityOpen>
  }
}
