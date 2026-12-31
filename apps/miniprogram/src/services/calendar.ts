import { CommandError, requireVersion, taskInstant, type Bus, type TaskView } from '@orange/contracts'

export const intervals = ['once', 'day', 'week', 'month'] as const
export type Interval = (typeof intervals)[number]
export type CalendarResult = 'success' | 'denied' | 'cancel' | 'failed' | 'unsupported'
export type CalendarAdapter = (event: ReturnType<typeof calendarEvent>) => Promise<CalendarResult>

// 微信日历使用 Unix 秒，家庭命令使用毫秒。重复仅影响导出的事件。
export function calendarEvent(title: string, taskAt: number, now: number, minutes: number, repeat: Interval) {
  const day = new Date(taskAt + 8 * 3600000).getUTCDate()
  if (
    !title.trim() ||
    !Number.isSafeInteger(taskAt) ||
    !Number.isSafeInteger(minutes) ||
    minutes < 0 ||
    taskAt - minutes * 60000 <= now ||
    !intervals.includes(repeat) ||
    (repeat === 'month' && day > 28)
  )
    throw new CommandError('INVALID_INPUT')
  return {
    title,
    startTime: Math.floor(taskAt / 1000),
    alarm: true,
    alarmOffset: minutes * 60,
    ...(repeat === 'once' ? {} : { repeatInterval: repeat })
  }
}
export class CalendarWriter {
  private busy = false
  async add(
    bus: Bus,
    task: TaskView | (Pick<TaskView, 'version' | 'sourceFacts' | 'title' | 'done'> & { personalId: string }),
    title: string,
    minutes: number,
    repeat: Interval,
    write: CalendarAdapter,
    current: () => boolean = () => true
  ) {
    if (this.busy) return 'busy'
    this.busy = true
    try {
      const target =
        'personalId' in task
          ? { personalId: task.personalId }
          : { taskId: task.taskId, familyId: task.familyId }
      const view = await bus.call('reminder.options', target)
      // 云端核验期间如果已离开详情或修改分工，不能再弹出系统写入。
      if (!current()) throw new CommandError('FORBIDDEN')
      requireVersion(view.version, task.version)
      if (view.taskAt !== taskInstant(task)) throw new CommandError('STALE_VERSION')
      return await write(calendarEvent(title, view.taskAt, view.now, minutes, repeat))
    } finally {
      this.busy = false
    }
  }
}
