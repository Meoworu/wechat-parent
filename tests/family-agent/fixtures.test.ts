import data from '../../specs/002-family-agent/contracts/decision-cases.json'
import { checkCases } from '../fixtures'
checkCases(data.cases.map(({ id, input, expected }) => ({
  id, input: { ...data.defaults, ...input }, expect: expected
})), 16)
