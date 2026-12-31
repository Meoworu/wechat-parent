import type { Observation } from './observations'

// 仅接收经内部服务核验的事件。单项分享与外部帮手不在本包创建。
export function temporary<T extends Pick<Observation,'familyId'|'taskId'|'assignmentVersion'>>(
  rows: T[],
  event: {
    familyId: string
    taskId: string
    assignmentVersion: number
    kind: 'ignored' | 'withdrawn' | 'checkin' | 'completed'
  }
) {
  if (event.kind !== 'completed') return rows
  return rows.filter(
    (row) =>
      row.familyId !== event.familyId ||
      row.taskId !== event.taskId ||
      row.assignmentVersion > event.assignmentVersion
  )
}
