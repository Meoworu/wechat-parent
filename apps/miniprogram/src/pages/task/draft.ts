import { CommandError, type Bus, type Session, type TaskView, type ScheduleTime, type Saved } from '@orange/contracts'
import type { People } from '../../components/TaskPeople'
import { newId, save } from '../../services/write'

export class Draft {
  private localItemId = newId()
  private operationId = newId()
  private lastInput?: string
  private details?: Saved
  private current?: TaskView
  private assignmentId = newId()
  unknown = false
  readonly plan?: ScheduleTime

  constructor(private bus: Bus, readonly familyId: string, readonly today: string,
    readonly task?: TaskView, readonly copyId?: string, readonly template?: TaskView) {
    const original = task ?? template
    this.current = task
    this.plan = original?.homeSchedule ?? (task ? undefined : { date: template?.sourceFacts?.date ?? today, precision: 'day' })
  }
  async checkAccess(session: Session) {
    const current = await this.bus.call('session.open', {})
    if (this.familyId !== session.familyId || current.familyId !== session.familyId ||
        current.actorId !== session.actorId || current.membershipGeneration !== session.membershipGeneration)
      throw new CommandError('FORBIDDEN')
  }
  async submit(value: string, homeSchedule?: ScheduleTime, people?: People) {
    const title = value.trim()
    if (!title) throw new CommandError('INVALID_INPUT')
    const signature = JSON.stringify([title, homeSchedule, people])
    if (this.lastInput && this.lastInput !== signature) {
      if (this.unknown) throw new CommandError('CHECK_STATUS')
      this.operationId = newId()
      this.assignmentId = newId()
      this.details = undefined
    }
    this.lastInput = signature
    const base = { familyId: this.familyId, operationId: this.operationId, title }
    try {
      if (!this.task) {
        const result = await save(this.bus, 'task.create', { ...base, localItemId: this.localItemId,
          homeSchedule, copyId: this.copyId, ...people }, this.unknown)
        this.unknown = false
        return result
      }
      const task = this.current!
      const childId = people ? people.childId : task.childId
      // 详情和分工使用不同命令，分工重试不能重复改写详情。
      const changed = title !== task.title || childId !== task.childId ||
        JSON.stringify(homeSchedule) !== JSON.stringify(task.homeSchedule)
      if (!this.details && changed) this.details = await save(this.bus, 'task.edit', { ...base,
        taskId: task.taskId, expectedVersion: task.version, childId: childId ?? null,
        homeSchedule: homeSchedule ?? null }, this.unknown)
      let result = this.details ?? { task, viewRevision: 0 }
      this.current = result.task
      const previous = task.responsibleCaregiverId ?? task.plannedCaregiverId
      if (people && previous !== people.caregiverId) {
        result = await save(this.bus, 'assignment.choose', { familyId: this.familyId, operationId: this.assignmentId,
          taskId: task.taskId, caregiverId: people.caregiverId ?? null, expectedVersion: result.task.version,
          intent: previous || people.intent==='once' ? 'once' : 'firstChoice' }, this.unknown)
      }
      this.unknown = false
      return result
    } catch (error) {
      this.unknown = error instanceof CommandError && error.code === 'CHECK_STATUS'
      throw error
    }
  }
}
