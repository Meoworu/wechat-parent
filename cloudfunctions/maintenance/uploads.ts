import { type Database, key, randomId, ensure } from '../family/core/cloudbase'
export interface Upload {
  kind: 'upload'
  state: 'pending'
  id: string
  actorId: string
  due: number
  started?: boolean
  mediaKind?: 'image' | 'voice'
  partId?: string
}
export async function cleanup(remove: () => Promise<void>) {
  try {
    await remove()
  } catch {
    /* 保留登记记录，维护作业按到期时间重试 */
  }
}
export function uploads(db: Database, now = Date.now) {
  const finish = (item: Upload) => cleanup(() => db.run((tx) => tx.remove(item.id)))
  return {
    async prepare(actorId: string, partId?: string, mediaKind: 'image' | 'voice' = 'image') {
      const uploadId = randomId(),
        id = key('upload', uploadId)
      const item: Upload = { kind: 'upload', state: 'pending', id, actorId, due: now() + 300000 }
      if (partId) Object.assign(item, { mediaKind, partId })
      await db.run((tx) => tx.put(id, item))
      return { uploadId }
    },
    async take(actorId: string, ref: string) {
      return db.run(async (tx) => {
        const item = await tx.get<Upload>(key('upload', ref))
        ensure(item && item.actorId === actorId && !item.mediaKind && !item.started && item.due > now())
        item.started = true
        await tx.put(item.id, item)
        return item
      })
    },
    finish,
    async sweep() {
      for (const row of await db.query<Upload>({ kind: 'upload', state: 'pending' }, now())) await finish(row)
    }
  }
}
