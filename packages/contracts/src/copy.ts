import * as v from 'valibot'
import { id, recordFields, version } from './common'

export const copySchema = v.pipe(v.strictObject({
  ...recordFields, copyId: id, sourceId: id, sourceRevision: v.pipe(version, v.minValue(1)),
  snapshotId: v.optional(id), state: v.picklist(['creating','ready']),
  cursor: version, itemCount: v.pipe(version, v.minValue(1))
}), v.check(c => c.state === 'ready' ? c.cursor === c.itemCount : c.cursor < c.itemCount))
export type FamilyCopy = v.InferOutput<typeof copySchema>
export const copyKey = (familyId: string, sourceId: string) => JSON.stringify([familyId, sourceId])
