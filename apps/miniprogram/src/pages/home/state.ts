import {
  CommandError,
  type Bus,
  type Input,
  type Schedule,
  type Session,
  type TaskView
} from '@orange/contracts'
import { newId, save } from '../../services/write'

type Pending = {
  target: boolean
  request: Input<'task.setDone'>
  status: 'pending' | 'failed' | 'unknown'
}

export class HomeState {
  view?: Schedule
  error = false
  private seq = 0
  private writes = 0
  childId?: string
  children: import('@orange/contracts').Child[] = []
  private rows = new Map<string, Pending>()

  constructor(
    private bus: Bus,
    readonly session: Session,
    private notify: () => void,
    private reload?: () => void
  ) {}

  private refreshing = false
  async poll() {
    if (!this.refreshing) await this.refresh(this.childId)
  }

  async refresh(childId?: string, force = false): Promise<void> {
    const seq = ++this.seq
    this.refreshing = true
    const writes = this.writes
    if (this.childId !== childId) {
      this.childId = childId
      this.view = undefined
      this.notify()
    }
    const cached = force ? undefined : this.view
    try {
      const response = await this.bus.call('schedule.list', {
        familyId: this.session.familyId,
        childId,
        knownScope: cached?.scope,
        knownRevision: cached?.viewRevision
      })
      if (
        seq !== this.seq ||
        response.scope.familyId !== this.session.familyId ||
        response.scope.childId !== childId ||
        response.scope.timezone !== this.session.timezone
      )
        return
      if (writes !== this.writes) {
        await this.refresh(childId, true)
        return
      }
      if ('groups' in response && (!this.view || response.viewRevision >= this.view.viewRevision)) {
        this.children = response.children ?? []
        if (childId && this.children.length < 2) return this.refresh(undefined, true)
        this.view = response
      }
      this.error = false
    } catch (error) {
      if (seq !== this.seq) return
      if (error instanceof CommandError && error.code === 'FORBIDDEN') {
        this.view = undefined
        this.children = []
        this.rows.clear()
        if (childId) return this.refresh(undefined, true)
        this.reload?.()
      }
      this.error = true
    } finally {
      if (seq === this.seq) this.refreshing = false
    }
    this.notify()
  }

  status(id: string) {
    return this.rows.get(id)?.status
  }
  display(task: TaskView): TaskView {
    const pending = this.rows.get(task.taskId)
    return pending?.status === 'pending' ? { ...task, done: pending.target } : task
  }
  get showEmptyGuide() {
    return !this.error && !this.childId && this.view?.groups.length === 0
  }
  get remaining() {
    const today = this.view?.groups.find((g) => g.day === this.view?.scope.today)
    return (
      today?.tasks.filter(
        (t) => !this.display(t).done && !['cancelled', 'left'].includes(t.activity?.state ?? '')
      ).length ?? 0
    )
  }
  private task(id: string) {
    return this.view?.groups.flatMap((g) => g.tasks).find((t) => t.taskId === id)
  }
  private request(task: TaskView, done: boolean) {
    return {
      familyId: task.familyId,
      taskId: task.taskId,
      expectedVersion: task.doneVersion,
      done,
      operationId: newId()
    }
  }
  async toggle(id: string) {
    const task = this.task(id)
    if (!task) return
    const row = this.rows.get(id)
    if (row?.status === 'pending') {
      row.target = !row.target
      this.notify()
      return
    }
    if (row) return this.retry(id)
    const entry: Pending = { target: !task.done, request: this.request(task, !task.done), status: 'pending' }
    this.rows.set(id, entry)
    await this.flush(id, entry)
  }
  async retry(id: string) {
    const row = this.rows.get(id)
    if (!row || row.status === 'pending') return
    const current = this.task(id)
    if (row.status === 'failed' && current && row.request.expectedVersion !== current.doneVersion)
      row.request = this.request(current, row.target)
    await this.flush(id, row)
  }

  // 每行只有一个请求在途。确认值写回原位置，下一次只发送尚未实现的最后意图。
  private async flush(id: string, row: Pending) {
    const checkFirst = row.status === 'unknown'
    row.status = 'pending'
    this.notify()
    try {
      const result = await save(this.bus, 'task.setDone', row.request, checkFirst)
      this.writes++
      const current = this.task(id)
      if (this.view && current && current.version <= result.task.version) {
        for (const group of this.view.groups) {
          const index = group.tasks.indexOf(current)
          if (index >= 0) group.tasks[index] = result.task
        }
        // 单行响应不能证明其他行已同步，保留列表版本让下次刷新核对。
      }
      if (row.target !== row.request.done && row.target !== result.task.done) {
        row.request = this.request(result.task, row.target)
        await this.flush(id, row)
        return
      }
      this.rows.delete(id)
    } catch (error) {
      const code = error instanceof CommandError ? error.code : undefined
      if (code === 'STALE_VERSION') await this.refresh(this.childId, true)
      if (code === 'CHECK_STATUS') row.status = 'unknown'
      else if (this.task(id)?.done === row.target) this.rows.delete(id)
      else row.status = 'failed'
    }
    this.notify()
  }
}
