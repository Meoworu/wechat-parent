import { DuplicateKey, collection, environment, ensure, type Database, type Tx } from './cloudbase'

// 仅在云函数加载 SDK，客户端没有数据库访问路径。
export function platform() {
  const sdk = require('wx-server-sdk')
  ensure((process.env.TCB_ENV || process.env.SCF_NAMESPACE) === environment)
  sdk.init({ env: environment, throwOnNotFound: false })
  return sdk
}
export function database(sdk: ReturnType<typeof platform>): Database {
  const db = sdk.database({ throwOnNotFound: false })
  return {
    run: (work) =>
      db.runTransaction(async (raw: ReturnType<typeof sdk.database>) => {
        const doc = (id: string) => raw.collection(collection).doc(id)
        const tx: Tx = {
          async get(id) {
            // PG Document 在事务中读取空文档会抛错，throwOnNotFound 只覆盖传统返回格式。
            try {
              const { data } = await doc(id).get()
              if (!data) return
              const { _id, ...value } = data
              return value
            } catch (error) {
              if (/Document not found$/.test(String((error as Error).message || error))) return
              throw error
            }
          },
          async lockUsage(id) {
            await doc(id).update({ data: { reserved: db.command.inc(0) } })
          },
          async lockAccount(id) {
            await doc(id).update({ data: { revision: db.command.inc(1) } })
          },
          async lockActivity(id) {
            await doc(id).update({ data: { revision: db.command.inc(0) } })
          },
          async lockHome(id) {
            // PG Document 并发读可能拿到同一旧快照，先取行写锁，再读成员及版本。
            await doc(id).update({ data: { agentRevision: db.command.inc(0) } })
          },
          async incrementRevision(id) {
            await doc(id).update({ data: { revision: db.command.inc(1) } })
          },
          async insert(id, value) {
            try {
              await raw
                .collection(collection)
                .add({ data: { ...JSON.parse(JSON.stringify(value)), _id: id } })
            } catch (error) {
              if (/duplicate key|E11000|already exists|duplicate.*_id|唯一约束/i.test(String(error)))
                throw new DuplicateKey()
              throw error
            }
          },
          async put(id, value) {
            await doc(id).set({ data: JSON.parse(JSON.stringify(value)) })
          },
          async remove(id) {
            await doc(id).remove()
          }
        }
        return work(tx)
      }, 3),
    async query(filter, before) {
      const rows: any[] = []
      const where = before === undefined ? filter : { ...filter, due: db.command.lte(before) }
      let lastId: string | undefined
      for (;;) {
        const { data } = await db
          .collection(collection)
          .where(lastId ? { ...where, _id: db.command.gt(lastId) } : where)
          .orderBy('_id', 'asc')
          .limit(100)
          .get()
        for (const { _id, ...row } of data) rows.push(row)
        if (data.length < 100) return rows
        const cursor = data[data.length - 1]._id
        ensure(typeof cursor === 'string' && !!cursor && cursor !== lastId, 'STALE_VERSION')
        lastId = cursor
      }
    }
  }
}
