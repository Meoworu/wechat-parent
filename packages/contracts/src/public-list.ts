import * as v from 'valibot'
import { calendarDay, CommandError, id, version } from './common'
import { nonBlank } from './fields'
import { factFields, minute, pending } from './notice'
import type { Source } from './source'

const publicItem = v.pipe(v.strictObject({
  title: nonBlank, kind: factFields.kind, date: calendarDay, time: v.optional(minute), place: v.optional(nonBlank)
}), v.check(row => !pending(row)))
const publicItems = v.pipe(v.array(publicItem), v.minLength(1))
export const publicList = v.strictObject({ title: nonBlank, items: publicItems })
export type PublicList = v.InferOutput<typeof publicList>
export const snapshotSchema = v.strictObject({
  snapshotId: id, sourceId: id, sourceRevision: version, refDigest: id, title: nonBlank, publicItems,
  state: v.picklist(['preview','active','expired'])
})
export type Snapshot = v.InferOutput<typeof snapshotSchema>
export function isPrivate(text: string, names: string[]) {
  const normalized = text.replace(/[\s\-()+]/g, '')
  return /爸爸|妈妈|奶奶|爷爷|外[公婆]|舅舅|大宝|二宝|我家|装书包|联系方式|微信|电话|手机|@|https?:|[0-9]{7,}/i.test(normalized)
    || names.some(name => !!name && normalized.includes(name.replace(/\s/g,'')))
}
export function projectList(source: Source, names: string[]): PublicList {
  const items = source.reviewedItems.filter(r => r.scope === 'public').map(row => {
    if (pending(row) || isPrivate(row.title, names) || isPrivate(row.place ?? '', names))
      throw new CommandError('REVIEW_REQUIRED')
    const { title, kind, date, time, place } = row
    return { title, kind, date, time, place }
  })
  if (!items.length || isPrivate(source.title, names)) throw new CommandError('REVIEW_REQUIRED')
  return v.parse(publicList, { title: source.title, items })
}
