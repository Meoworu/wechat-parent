import {
  DuplicateKey,
  service,
  identity,
  type Database,
  type Tx
} from '../../cloudfunctions/family/core/cloudbase'

// 本地只替换数据库和可信上下文，命令与部署产物共用。
export function setup() {
  const locks: string[] = [],
    inserts: string[] = []
  let lost = false,
    fail = false
  let now = Date.parse('2026-12-29T09:00:00+08:00'),
    tail = Promise.resolve()
  let docs = new Map<string, any>()
  const db: Database = {
    async run(work) {
      const prev = tail
      let release!: () => void
      tail = new Promise<void>((resolve) => (release = resolve))
      await prev
      try {
        const data = structuredClone(docs)
        const tx: Tx = {
          lockActivity: async () => {
            locks.push('activity')
          },
          lockHome: async () => {
            locks.push('home')
          },
          lockAccount: async () => {
            locks.push('account')
          },
          get: async (id) => data.get(id),
          incrementRevision: async (id) => {
            data.get(id).revision++
          },
          insert: async (id, value) => {
            inserts.push(id)
            if (data.has(id)) throw new DuplicateKey()
            await tx.put(id, value)
          },
          put: async (id, value) => {
            data.set(id, JSON.parse(JSON.stringify(value)))
          },
          remove: async (id) => {
            data.delete(id)
          }
        }
        const result = await work(tx)
        if (fail) {
          fail = false
          throw Error('ROLLBACK')
        }
        docs = data
        if (lost) {
          lost = false
          throw Error('CHECK_STATUS')
        }
        return structuredClone(result)
      } finally {
        release()
      }
    },
    async query(filter, before) {
      return [...docs.values()]
        .filter(
          (x) =>
            Object.entries(filter).every(([k, v]) => x[k] === v) && (before === undefined || x.due <= before)
        )
        .map((x) => structuredClone(x))
    }
  }
  const client = (name: string, scope?: Parameters<typeof service>[4]) =>
    service(db, identity({ APPID: 'wx48d26c4c06bdfdbe', OPENID: name }), () => now, undefined, scope, 'test')
  const a = client('a'),
    b = client('b'),
    c = client('c')
  return {
    db,
    a,
    b,
    c,
    client,
    locks,
    inserts,
    loseReply: () => {
      lost = true
    },
    rollback: () => {
      fail = true
    },
    advance: (ms: number) => (now += ms),
    now: () => now,
    docs: () => [...docs.values()]
  }
}
