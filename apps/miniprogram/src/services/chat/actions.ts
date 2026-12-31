import {
  listInputs,
  parse,
  CommandError,
  type Bus,
  type Commands,
  type ErrorCode,
  type Input,
  type Output
} from '@orange/contracts'
import type { ChatCard } from './card'
import { outside } from './merge'

export type Status =
  'idle' | 'running' | 'succeeded' | 'creating' | 'unknown' | 'failed' | 'stale' | 'forbidden'
type Step = 'source.save' | 'checklist.claim'
export type ActionStep = {
  cardId: string
  step: Step
  operationId: string
  targetRef: string
  baseVersion: number
  status: Status
  resultRef?: string
  lastCode?: ErrorCode
}

export function buttons(card: ChatCard, status: Status, available?: boolean) {
  if (status === 'forbidden') return []
  const labels = {
    idle: '加入日程',
    running: '正在加入…',
    succeeded: '查看日程',
    creating: '继续加入',
    unknown: '核对结果',
    failed: '重试',
    stale: '核对日程'
  }
  const actions = [
    { label: card.originalCardId ? '查看原日程' : labels[status], disabled: status === 'running' }
  ]
  if (card.kind !== 'home' && available !== false)
    actions.push({
      label: outside[card.kind],
      disabled: !available || status === 'running' || status === 'unknown'
    })
  return actions
}

export function failedStatus(code?: ErrorCode): Status {
  if (code === 'FORBIDDEN' || code === 'LINK_UNAVAILABLE') return 'forbidden'
  if (code === 'STALE_VERSION' || code === 'REQUEST_CHANGED' || code === 'IDEMPOTENCY_CONFLICT')
    return 'stale'
  if (!code || code === 'CHECK_STATUS' || code === 'UNAVAILABLE') return 'unknown'
  return 'failed'
}

// 操作号由共用 DraftSession 生成。记录其实际发出的步骤，不另起写请求。
export class ActionLog {
  readonly steps: ActionStep[] = []
  private signatures = new Map<string, string>()
  track(bus: Bus, cardId: string, current: () => boolean): Bus {
    return {
      call: async <K extends keyof Commands>(action: K, input: Input<K>): Promise<Output<K>> => {
        if (!current()) throw new CommandError('FORBIDDEN')
        if (action !== 'source.save' && action !== 'checklist.claim') return bus.call(action, input)
        const x = input as Input<Step>
        if ('classRef' in x) throw new CommandError('FORBIDDEN')
        const signature = JSON.stringify([action, parse(listInputs[action as Step], x)])
        const prior = this.signatures.get(x.operationId)
        if (prior && prior !== signature) throw new CommandError('IDEMPOTENCY_CONFLICT')
        this.signatures.set(x.operationId, signature)
        let step = this.steps.find((s) => s.operationId === x.operationId)
        if (!step) {
          step = {
            cardId,
            step: action as Step,
            operationId: x.operationId,
            status: 'idle',
            targetRef: 'revision' in x ? (x.draftRef ?? x.sourceId!) : x.sourceId,
            baseVersion: 'revision' in x ? x.revision : x.expectedVersion
          }
          this.steps.push(step)
        }
        step.status = 'running'
        delete step.lastCode
        try {
          const result = await bus.call(action, input)
          if (!current()) throw new CommandError('FORBIDDEN')
          const value = result as Output<Step>
          step.resultRef = 'sourceId' in value ? value.sourceId : value.copyId
          step.status = 'state' in value && value.state === 'creating' ? 'creating' : 'succeeded'
          return result
        } catch (error) {
          step.lastCode = (error as CommandError)?.code
          step.status = failedStatus(step.lastCode)
          throw error
        }
      }
    }
  }
}
