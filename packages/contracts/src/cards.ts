import * as v from 'valibot'
import { id } from './common'
import { draftRef } from './source'
import type { Command } from './commands'
import type { FamilyCopy } from './copy'

const token = v.pipe(id, v.maxLength(100))
const locator = v.union([
  v.strictObject({ familyId: token, draftRef: v.pipe(draftRef, v.regex(/^chat_.+/)) }),
  v.strictObject({ familyId: token, sourceId: token }),
  v.strictObject({ familyId: token, copyId: token }),
  v.strictObject({ familyId: token, taskId: token })
])
export const cardInputs = { 'chat.clock': v.strictObject({}), 'card.resolve': locator }
export type CardResolution = {
  state: 'new' | 'saved' | 'creating' | 'ready'
  sourceId?: string
  revision?: number
  copyId?: string
  copyVersion?: number
  taskId?: string
  taskVersion?: number
  actions: ('save' | 'claim' | 'resume' | 'view')[]
  canResume: boolean
}
declare module './commands' {
  interface Commands {
    'chat.clock': Command<Record<string, never>, number>
    'card.resolve': Command<v.InferOutput<typeof locator>, CardResolution>
  }
}

// 仅投影已验权的引用。按结果查不反向暴露作者私人来源。
export function cardProjection(
  source?: { sourceId: string; revision: number },
  copy?: FamilyCopy,
  resumable = false,
  task?: { taskId: string; version: number }
): CardResolution {
  const state = task ? 'ready' : (copy?.state ?? (source ? 'saved' : 'new'))
  const canResume = state === 'creating' && resumable
  return {
    state,
    canResume,
    actions:
      state === 'new'
        ? ['save']
        : state === 'saved'
          ? ['claim']
          : state === 'ready'
            ? ['view']
            : canResume
              ? ['resume']
              : [],
    ...(source && { sourceId: source.sourceId, revision: source.revision }),
    ...(copy && { copyId: copy.copyId, copyVersion: copy.version }),
    ...(task && { taskId: task.taskId, taskVersion: task.version })
  }
}
