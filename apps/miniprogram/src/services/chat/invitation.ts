import { CommandError, type Bus } from '@orange/contracts'
export async function choices(bus: Bus, familyId: string, copyId: string) {
  const list = await bus.call('schedule.list', { familyId })
  if (!('groups' in list)) throw new CommandError('CHECK_STATUS')
  const tasks = list.groups.flatMap((g) => g.tasks).filter((t) => t.copyId === copyId && !!t.sourceItemId)
  if (!tasks.length) throw new CommandError('REVIEW_REQUIRED')
  return tasks
}
