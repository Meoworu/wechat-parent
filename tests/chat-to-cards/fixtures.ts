import cases from '../../specs/005-chat-to-cards/contracts/cases.json'
import type { Session } from '../../packages/contracts/src'

export const spring =
  '周三春游，早上 8 点在学校东门集合。请穿运动校服，带水壶和遮阳帽。周二晚 9 点前请家长签好回执。'
export const correction = '更正一下，集合时间提前到 7:50，地点不变。'
export const expected = cases.intents.map((x) => x.expected)
export const inputs = cases.intents.map((x) => x.text)
export const message = (text = spring, date = cases.referenceDate, id = '1') => ({
  operationId: 'op_' + id,
  partId: 'p_' + id,
  attempt: 1,
  date,
  timezone: 'Asia/Shanghai' as const,
  kind: 'text' as const,
  segments: [{ segmentId: 'local_' + id, text }]
})
export function home(actorId = 'a', familyId = 'A', membershipGeneration = 1): Session {
  return {
    actorId,
    familyId,
    membershipGeneration,
    role: 'owner',
    timezone: cases.timezone,
    familyIds: ['A', 'B']
  }
}
export function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}
