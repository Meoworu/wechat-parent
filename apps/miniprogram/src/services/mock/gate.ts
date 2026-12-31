import type { Task } from '@orange/contracts'
import type { Home } from '../../../../../cloudfunctions/family/core/cloudbase'
import type { Link, Target } from '../../../../../cloudfunctions/family/activity/model'
import type { Activity, Response } from '../../../../../cloudfunctions/family/activity/state'
import { eligibility } from '../../../../../cloudfunctions/family/activity/gate'
import { digest } from '../../../../../cloudfunctions/family/handoff/links'
import type { Database } from './store'
export const mockKey = (...parts: string[]) => digest(parts).slice(0, 32)
export function gate(db: Database, task: Pick<Task, 'taskId' | 'familyId'>, actor = '', personal = false) {
  const id = personal
    ? (db.activities?.[task.taskId] as { activityId?: string })?.activityId
    : db.activityTasks?.[task.taskId]
  if (!id) return
  const k = mockKey('activityTarget', id, personal ? 'personal' : 'family', personal ? actor : task.familyId)
  const a = db.activities?.[mockKey('act', id)] as Activity,
    t = db.activities?.[k] as Target
  if (!a || !t || t.taskId !== task.taskId) throw Error('ACTIVITY_MISSING')
  const members = db.memberships!.filter((m) => m.familyId === task.familyId)
  const rows = (personal ? [{ actorId: actor }] : members).map(({ actorId }) => ({
    l: db.activities?.[mockKey('activityLink', k, actorId)] as Link,
    r: db.activities?.[mockKey('response', id, actorId)] as Response
  }))
  return eligibility(a, t, rows, actor, personal ? undefined : ({ members } as Home))
}
