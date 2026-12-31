import * as v from 'valibot'
import { id, version } from './common'
import type { Command } from './commands'
import type { Suggestion } from './preparation'
const target = { familyId: id, copyId: id }
export const followInputs = {
  'preparation.check': v.strictObject({ ...target, retry: v.optional(v.boolean()) }),
  'preparation.resolve': v.strictObject({
    ...target,
    operationId: id,
    expectedVersion: version,
    digest: id,
    actionKey: id,
    choice: v.picklist(['apply', 'ignore'])
  })
}
export type Gap = { taskId: string; needs: ('unfinished' | 'assign' | 'confirm' | 'conflict')[] }
export type FollowResult = {
  state: 'cancelled' | 'outside' | 'running' | 'failed' | 'done'
  revision: number
  window?: 'eve' | 'morning'
  digest?: string
  gaps: Gap[]
  pending: Suggestion[]
  targets: { taskId: string; itemId: string }[]
}
declare module './commands' {
  interface Commands {
    'preparation.check': Command<v.InferOutput<(typeof followInputs)['preparation.check']>, FollowResult>
    'preparation.resolve': Command<v.InferOutput<(typeof followInputs)['preparation.resolve']>, void>
  }
}
