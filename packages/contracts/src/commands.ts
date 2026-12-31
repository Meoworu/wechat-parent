import { CommandError, type ID } from './common'
import type { Membership } from './membership'

export type Session = Readonly<{
  actorId: ID
  membershipGeneration: number
  familyId: ID
  timezone: string
  role: Membership['role']
  familyIds: readonly ID[]
}>
export type Write = { familyId: ID, operationId: ID }
export type Update = Write & { expectedVersion: number }
export type Command<Input, Output> = { input: Input, output: Output }

// 各业务模块在自己的契约里扩展 Commands，服务端仍须单独注册处理函数。
export interface Commands {
  'session.open': Command<Record<string, never>, Session>
  'family.select': Command<Write, Session>
}
export type Input<K extends keyof Commands> = Commands[K]['input']
export type Output<K extends keyof Commands> = Commands[K]['output']
export type Handlers = { [K in keyof Commands]: (input: Input<K>) => Promise<Output<K>> }
export interface Bus {
  call<K extends keyof Commands>(action: K, input: Input<K>): Promise<Output<K>>
}
export function commandBus(handlers: Partial<Handlers>): Bus {
  return {
    async call<K extends keyof Commands>(action: K, input: Input<K>) {
      if (!Object.prototype.hasOwnProperty.call(handlers, action)) throw new CommandError('UNAVAILABLE')
      const handle = handlers[action] as Handlers[K] & ((value: Input<K>) => Promise<Output<K>>)
      return handle(input)
    }
  }
}
export function requireVersion(actual: number, expected: number) {
  if (actual !== expected) throw new CommandError('STALE_VERSION')
}
export type TaskRef = Readonly<{ familyId: ID, taskId: ID }>
export interface TaskExtensions {
  firstAssignment(task: TaskRef & Partial<import('./task').Task>, decision?: import('./agent').Decision): { plannedCaregiverId?: ID }
  onChange(task: TaskRef & Partial<import('./task').Task>, reason: 'details' | 'completed' | 'assignment'): void
}
export const manual: TaskExtensions = {
  firstAssignment: () => ({}),
  onChange: () => {}
}
