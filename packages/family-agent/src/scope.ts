import { bandAt, transport, type AgentScope, type Kind, type Range } from '@orange/contracts'

export interface ScheduleInput {
  familyId: string
  childId?: string
  taskKind: Kind
  scheduledAt?: number
  endAt?: number
  pending?: boolean
  dayKind?: Range['dayKind']
  period?: Range['timeBand']
  dateAt?: number
}
export function scopeFor(
  input: ScheduleInput,
  children: string[],
  timezone = 'Asia/Shanghai'
): AgentScope | undefined {
  const { familyId, taskKind, scheduledAt, period } = input
  const childId = input.childId ?? (children.length === 1 ? children[0] : undefined)
  if (!childId || !children.includes(childId) || input.pending || taskKind === 'other' || taskKind === 'transport')
    return
  if (scheduledAt === undefined && (!period || transport(taskKind))) return
  const at = scheduledAt ?? input.dateAt
  if (at === undefined || !Number.isFinite(at)) return
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(at)
  const part = (key: string) => parts.find((x) => x.type === key)!.value
  return {
    familyId,
    childId,
    taskKind,
    dayKind: input.dayKind ?? (/Sat|Sun/.test(part('weekday')) ? 'weekend' : 'weekday'),
    timeBand: scheduledAt === undefined ? period! : bandAt(Number(part('hour')))
  }
}
export function interval(at: number, end?: number): [number, number] {
  return end === undefined ? [at - 900000, at + 900000] : [at, end]
}
