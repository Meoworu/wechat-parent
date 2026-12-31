import * as v from 'valibot'
import { id, version } from './common'
import type { Kind } from './agent'
import type { Command } from './commands'

const target = { familyId: id, taskId: id }
const write = { operationId: id }
const update = { ...write, expectedVersion: version }
const link = { ref: id }
const text = v.pipe(v.string(), v.trim(), v.maxLength(180))
const decision = {
  familyId: id,
  requestId: id,
  responseId: id,
  ...update,
  detailsVersion: version,
  responseVersion: version
}
export const helpInputs = {
  'help.prepare': v.strictObject({
    ...target,
    ...update,
    instruction: text,
    accessUntil: v.optional(v.pipe(v.number(), v.safeInteger()))
  }),
  'help.activate': v.strictObject({ ...update, previewRef: id }),
  'help.open': v.strictObject(link),
  'help.respond': v.strictObject({
    ...link,
    ...write,
    willing: v.boolean(),
    displayAlias: v.pipe(v.string(), v.trim(), v.maxLength(16))
  }),
  'help.withdraw': v.strictObject({ ...link, ...update, responseId: id }),
  'help.review': v.strictObject({ ...target, requestId: id }),
  'help.reject': v.strictObject(decision),
  'help.confirm': v.strictObject({ ...decision, verified: v.boolean(), matchCode: id }),
  'help.detail': v.strictObject(link),
  'help.complete': v.strictObject({ ...link, ...update }),
  'help.quit': v.union([
    v.strictObject({ ...link, ...update }),
    v.strictObject({ ...target, requestId: id, ...update })
  ]),
  'help.revoke': v.strictObject({ familyId: id, requestId: id, ...update }),
  'help.status': v.union([
    v.strictObject({ ...link, operationId: v.optional(id) }),
    v.strictObject({ ...target, operationId: v.optional(id) })
  ])
}
export type Summary = { kind: Kind; taskAt: string; respondUntil: string; accessUntil: string }
export type Offer = { responseId: string; matchCode: string; version: number }
export type HelpReview = {
  version: number
  detailsVersion: number
  changed: boolean
  offers: (Offer & { displayAlias: string; avatar?: string })[]
}
export type Card = Summary & {
  actions: ('offer' | 'decline' | 'withdraw' | 'detail')[]
  mine?: Offer
  declined?: boolean
}
export type HelpProgress = {
  state: 'open' | 'waiting' | 'taken' | 'closed' | 'done'
  urgent?: boolean
  alias?: string
  canReview?: boolean
  canRevoke?: boolean
  canQuit?: boolean
  canResend?: boolean
  changed?: boolean
  version: number
}
export type HelpDetail =
  | {
      status: 'taken'
      instruction: string
      accessUntil: string
      version: number
      remainingMs: number
      grantVersion: number
      actions: ['complete', 'quit']
    }
  | { status: 'member'; familyId: string; taskId: string }
export type HelpStatus = {
  state: 'open' | 'offered' | 'taken' | 'ended' | 'changed' | 'done' | 'idle'
  recorded?: boolean
  progress?: HelpProgress
}
type Results = {
  'help.prepare': { previewRef: string; summary: Summary; instruction: string; version: number }
  'help.activate': { ref: string }
  'help.open': Card
  'help.respond': Card
  'help.withdraw': Card
  'help.review': HelpReview
  'help.reject': HelpStatus
  'help.confirm': HelpStatus
  'help.detail': HelpDetail
  'help.complete': HelpStatus
  'help.quit': HelpStatus
  'help.revoke': HelpStatus
  'help.status': HelpStatus
}
export type HelpAction = keyof Results
type HelpCommands = { [K in HelpAction]: Command<v.InferOutput<(typeof helpInputs)[K]>, Results[K]> }
declare module './commands' {
  interface Commands extends HelpCommands {}
}
