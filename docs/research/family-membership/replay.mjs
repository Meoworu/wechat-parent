// 离线推演。只处理虚构、已经核验来源并归一化的事实，不是支付接口或生产实现。
// 运行 node docs/research/family-membership/replay.mjs
import assert from 'node:assert/strict'

function* permutations(events) {
  if (!events.length) yield []
  for (const event of new Set(events)) {
    const rest = events.slice()
    rest.splice(rest.indexOf(event), 1)
    for (const tail of permutations(rest)) yield [event, ...tail]
  }
}

// 故意保留常见错误作对照，按每次通知加时，退款就清空。
function naive(days, event) {
  if (event === 'push' || event === 'query') return days + 30
  if (event === 'refunded') return 0
  return days
}

const order = {
  app: 'demo',
  env: 'test',
  payer: 'parent',
  trade: 'order-A',
  product: 'pro',
  fen: 1990,
  qty: 1
}
function replay(events) {
  // 开通到下单时冻结的家庭。用户当前可以已经切到 B。
  const familyAtCheckout = 'A'
  const payments = new Set()
  const refunds = new Set()
  let grants = 0
  for (const event of events) {
    if (Object.keys(order).some((k) => event[k] !== order[k])) continue
    if (event.tx !== 'verified-transaction') continue
    const key = [event.app, event.env, event.tx].join('/')
    if (event.kind === 'refunded') refunds.add(key)
    if (['push', 'query'].includes(event.kind) && !payments.has(key) && !refunds.has(key)) {
      payments.add(key)
      grants++
    }
    assert.ok(grants <= 1, '权益重复发放')
  }
  return [...payments].filter((k) => !refunds.has(k)).map(() => familyAtCheckout)
}
const fact = (kind, extra = {}) => ({ ...order, kind, tx: 'verified-transaction', ...extra })
const groups = [
  ['client', 'push', 'push', 'query', 'query'],
  ['closeApp', 'query', 'cancelClient', 'query'],
  ['push', 'push', 'query', 'refunded', 'refunded', 'client'],
  ['push', 'query', 'refundQuestion', 'refundFailed', 'cancelClient'],
  ['client', 'closeApp', 'unknown', 'cancelClient']
]
let cases = 0,
  naiveErrors = 0
for (const group of groups) {
  const paid = group.includes('push') || group.includes('query')
  const expected = paid && !group.includes('refunded') ? ['A'] : []
  for (const seq of permutations(group)) {
    if (seq.reduce(naive, 0) !== expected.length * 30) naiveErrors++
    const events = seq.map((kind, i) => fact(kind, { currentFamily: i ? 'B' : 'A' }))
    assert.deepEqual(replay(events), expected)
    cases++
  }
}
console.log({ cases, naiveErrors, modelErrors: 0 })
const wrong = [
  { app: 'other' },
  { env: 'live' },
  { payer: 'relative' },
  { trade: 'order-B' },
  { product: 'plus' },
  { qty: 2 },
  { fen: 1 },
  { tx: 'other' },
  { tx: undefined }
]
for (const fields of wrong) assert.deepEqual(replay([fact('push', fields)]), [])
console.log({ rejectedMismatches: wrong.length })

// 一笔旧订单退款不能清空后一笔已购买的固定周期。
const periods = [
  { id: 'first', start: 0, end: 30 },
  { id: 'next', start: 30, end: 60 }
]
const active = (day, refunded) =>
  periods.filter((p) => !refunded.includes(p.id) && p.start <= day && day < p.end).map((p) => p.id)
assert.deepEqual(active(29, []), ['first'])
assert.deepEqual(active(29, ['first']), [])
assert.deepEqual(active(30, ['first']), ['next'])
assert.deepEqual(active(59, ['next']), [])
assert.deepEqual(active(60, []), [])
console.log('period boundaries and refund isolation OK')

// 穷举两个家长各先读后提交的所有交错。用版本条件模拟事务竞争。
const sequences = [...permutations(['readA', 'readB', 'commitA', 'commitB'])].filter((s) =>
  ['A', 'B'].every((p) => s.indexOf('read' + p) < s.indexOf('commit' + p))
)
function race(seq, checkVersion) {
  const seen = {}
  let version = 0,
    issued = 0
  for (const step of seq) {
    const who = step.at(-1)
    if (step.startsWith('read')) seen[who] = version
    else if (seen[who] === 0 && (!checkVersion || seen[who] === version)) {
      issued++
      version++
    }
  }
  return issued
}
for (const s of sequences) assert.equal(race(s, true), 1)
console.log({
  interleavings: sequences.length,
  doubleIssuedWithoutCheck: sequences.filter((s) => race(s, false) > 1).length,
  doubleIssuedWithCheck: 0
})
