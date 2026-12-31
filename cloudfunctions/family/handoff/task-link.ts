import { requireVersion, type Task } from '@orange/contracts'
export { temporary } from '../../../packages/family-agent/src/temporary'

export interface Pointer {
  familyId: string
  taskId: string
  requestId: string
  detailsVersion: number
  assignmentVersion: number
}
export function linked(t: Task, p: Pointer) {
  return (
    t.familyId === p.familyId &&
    t.taskId === p.taskId &&
    t.handoffId === p.requestId &&
    (t.detailsVersion ?? 0) === p.detailsVersion &&
    (t.assignmentVersion ?? 0) === p.assignmentVersion
  )
}
export function setDone(t: Task, done: boolean, expectedVersion: number, updatedAt: string): Task {
  if (t.done === done) return t
  requireVersion(t.doneVersion, expectedVersion)
  return { ...t, done, updatedAt, doneVersion: t.doneVersion + 1, version: t.version + 1 }
}
