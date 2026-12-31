import data from '../../../specs/002-family-agent/contracts/decision-cases.json'

export const clock = { timezone: 'Asia/Shanghai', now: Date.parse('2026-12-29T09:00:00+08:00') }
export const fixtures = data.cases.map(({ id, input, expected }) => ({
  id,
  input: structuredClone({ ...data.defaults, ...input }),
  expected
}))
