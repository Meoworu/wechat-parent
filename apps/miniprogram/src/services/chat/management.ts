import type { Session, PublicFields } from '@orange/contracts'
import type { ChatCard } from './card'
import { sameScope } from './session'
import { newId } from '../write'
type Version = { activityId?: string; version?: number }
let pending:
  { owner: Session; key: string; version: Version; due: number; patch: Partial<PublicFields> } | undefined
export function suggest(owner: Session, a: Version, changes: NonNullable<ChatCard['proposal']>['changes']) {
  const patch: Partial<PublicFields> = {}
  for (const { field, after } of changes)
    if (field === 'title' || field === 'time' || field === 'date' || field === 'place') patch[field] = after
  const key = newId()
  pending = {
    owner,
    key,
    patch,
    version: { activityId: a.activityId, version: a.version },
    due: Date.now() + 600000
  }
  return key
}
export function proposed(session: Session | undefined, a: Version, key?: string) {
  if (
    !pending ||
    pending.key !== key ||
    pending.due <= Date.now() ||
    !sameScope(pending.owner, session) ||
    pending.version.activityId !== a.activityId ||
    pending.version.version !== a.version
  )
    return
  return pending.patch
}
