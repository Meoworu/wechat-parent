import { checks } from './check'
import { travel } from './travel'
import { changes } from './changes'
import { preparation } from './preparation'
import { apply } from './apply'
import type { Context } from '../core/cloudbase'
import { historyCommands } from './history'
import { policies } from './policy'
import { memory } from './memory'
export function agent(ctx: Context) {
  return {
    ...checks(ctx),
    ...travel(ctx),
    ...changes(ctx),
    ...historyCommands(ctx),
    ...policies(ctx),
    ...memory(ctx),
    ...preparation(ctx),
    ...apply(ctx)
  }
}
