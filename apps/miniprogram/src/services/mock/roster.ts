import {
  summary,
  editSelf,
  editProfile,
  protectPhoto
} from '../../../../../cloudfunctions/family/roster/profile'
import { identityView, createSelf, skipIdentity } from '../../../../../cloudfunctions/family/roster/identity'
import { selectFamily } from '@orange/contracts'
import { reconcile } from './handoff'
import { retire } from './agent'
import {
  CommandError,
  requireVersion,
  type Handlers,
  type Input,
  type TaskExtensions
} from '@orange/contracts'
import { newId } from '../write'
import type { Runtime } from './runtime'
import { clone, type Database, type Store } from './store'

export function privateNames(db: Database, familyId: string) {
  const { children, caregivers } = db.rosters[familyId]
  return [
    db.profiles?.[familyId]?.name ?? '',
    ...children.map((c) => c.nickname),
    ...caregivers.flatMap((c) => (c.displayName ? [c.label, c.displayName] : [c.label]))
  ]
}
export function removePerson(
  db: Database,
  familyId: string,
  person: import('@orange/contracts').Caregiver,
  updatedAt: string,
  extensions: TaskExtensions
) {
  const caregivers = db.rosters[familyId].caregivers
  caregivers.splice(caregivers.indexOf(person), 1)
  retire(db, familyId, person.caregiverId, false)
  for (const task of db.tasks) {
    if (
      task.familyId !== familyId ||
      ![task.responsibleCaregiverId, task.plannedCaregiverId].includes(person.caregiverId)
    )
      continue
    delete task.responsibleCaregiverId
    delete task.plannedCaregiverId
    task.assignmentState = 'unassigned'
    task.assignmentVersion = (task.assignmentVersion ?? 0) + 1
    task.updatedAt = updatedAt
    task.version++
    task.manualLock = true
    delete task.assignmentSource
    extensions.onChange(task, 'assignment')
  }
}
export function rosterView(db: Database, familyId: string, now: number) {
  const roster = clone(db.rosters[familyId])
  for (const c of roster.caregivers) {
    const row = db.invitations?.find(
      (i) =>
        i.familyId === familyId &&
        i.caregiverId === c.caregiverId &&
        i.state === 'pending' &&
        i.expiresAt > now
    )
    if (row) c.invite = { inviteId: row.inviteId, version: row.version }
  }
  return roster
}
export function rosters(store: Store, runtime: Runtime, extensions: TaskExtensions): Partial<Handlers> {
  type Mutation = 'child.save' | 'child.remove' | 'caregiver.save' | 'caregiver.remove' | 'caregiver.bindSelf'
  async function write(action: Mutation, x: Input<Mutation>) {
    await store.write(runtime, action, x, (db) => {
      const { familyId, expectedVersion } = x
      const { actorId, role } = runtime.session(familyId)
      if (role !== 'owner') throw new CommandError('FORBIDDEN')
      const roster = db.rosters[familyId]
      const { children, caregivers } = roster
      const updatedAt = runtime.now().toISOString()
      const base = { familyId, updatedAt, version: expectedVersion + 1 }
      const change = 'avatar' in x && x.avatar !== undefined ? { avatar: x.avatar ?? undefined } : {}
      if ('childId' in x || 'nickname' in x) {
        const child = children.find((c) => c.childId === x.childId)
        if (x.childId && !child) throw new CommandError('FORBIDDEN')
        requireVersion(child?.version ?? 0, expectedVersion)
        if (!('nickname' in x) || child?.nickname !== x.nickname) {
          const versions = (db.childrenVersion ??= {})
          versions[familyId] = (versions[familyId] ?? 0) + 1
        }
        if ('nickname' in x) {
          if (child) Object.assign(child, base, change, { nickname: x.nickname })
          else children.push({ ...base, ...change, nickname: x.nickname, childId: newId(), state: 'active' })
        } else if (child) {
          children.splice(children.indexOf(child), 1)
          retire(db, familyId, child.childId, true)
          for (const task of db.tasks) {
            if (task.familyId !== familyId || task.childId !== child.childId) continue
            delete task.childId
            task.detailsVersion = (task.detailsVersion ?? 0) + 1
            task.updatedAt = updatedAt
            task.version++
            extensions.onChange(task, 'details')
          }
        }
      } else {
        const person = caregivers.find((c) => c.caregiverId === x.caregiverId)
        if (
          person &&
          rosterView(db, familyId, runtime.now().getTime()).caregivers.find(
            (c) => c.caregiverId === person.caregiverId
          )?.invite
        )
          throw new CommandError('FORBIDDEN')
        if (x.caregiverId && !person) throw new CommandError('FORBIDDEN')
        requireVersion(person?.version ?? 0, expectedVersion)
        if ('label' in x) {
          protectPhoto(person, actorId, x.avatar)
          if (person) Object.assign(person, base, change, { label: x.label })
          else caregivers.push({ ...base, ...change, label: x.label, caregiverId: newId() })
        } else if (person) {
          if (person.memberRef) throw new CommandError('FORBIDDEN')
          if (action === 'caregiver.bindSelf') {
            if (caregivers.some((c) => c.memberRef === actorId)) throw new CommandError('FORBIDDEN')
            const m = db.memberships!.find((m) => m.familyId === familyId && m.actorId === actorId)!
            Object.assign(m, { caregiverId: person.caregiverId, updatedAt, version: m.version + 1 })
            Object.assign(person, base, { memberRef: actorId })
          } else {
            removePerson(db, familyId, person, updatedAt, extensions)
          }
        }
      }
      reconcile(db, runtime.now().getTime())
    })
    runtime.session(x.familyId)
    return rosterView(store.data, x.familyId, runtime.now().getTime())
  }
  const self = (db: Database, f: string) => selectFamily(runtime.session(f).actorId, f, db.memberships!)
  function view(f: string) {
    const db = store.data
    return identityView(self(db, f), db.rosters[f], db.identityPrompt?.[f])
  }
  return {
    'family.directory': (x) =>
      runtime.run(() =>
        runtime.session(x.familyId).familyIds.map((id, i) => summary(id, i + 1, store.data.profiles?.[id]))
      ),
    'family.profile': (x) =>
      runtime.run(() => {
        runtime.session(x.familyId)
        return clone(store.data.profiles?.[x.familyId] ?? { version: 0 })
      }),
    'family.saveProfile': async (x) => {
      await store.write(runtime, 'family.saveProfile', x, (db) => {
        if (self(db, x.familyId).role !== 'owner') throw new CommandError('FORBIDDEN')
        const profiles = (db.profiles ??= {})
        profiles[x.familyId] = editProfile(profiles[x.familyId], x)
      })
      runtime.session(x.familyId)
      return clone(store.data.profiles![x.familyId])
    },
    'caregiver.profile': async (x) => {
      await store.write(runtime, 'caregiver.profile', x, (db) => {
        const m = self(db, x.familyId)
        if (m.caregiverId !== x.caregiverId) throw new CommandError('FORBIDDEN')
        editSelf(
          db.rosters[x.familyId].caregivers.find((c) => c.caregiverId === x.caregiverId),
          m.actorId,
          x,
          runtime.now().getTime()
        )
      })
      runtime.session(x.familyId)
      return rosterView(store.data, x.familyId, runtime.now().getTime())
    },
    'family.identity': (x) => runtime.run(() => view(x.familyId)),
    'family.skipIdentity': async (x) => {
      await store.write(runtime, 'family.skipIdentity', x, (db) => {
        skipIdentity(self(db, x.familyId), x.expectedVersion, runtime.now().getTime())
        ;(db.identityPrompt ??= {})[x.familyId] = 'skipped'
      })
      return view(x.familyId)
    },
    'caregiver.createSelf': async (x) => {
      await store.write(runtime, 'caregiver.createSelf', x, (db) => {
        createSelf(self(db, x.familyId), db.rosters[x.familyId], x, newId(), runtime.now().getTime())
      })
      runtime.session(x.familyId)
      return rosterView(store.data, x.familyId, runtime.now().getTime())
    },
    'caregiver.avatar': async (x) => {
      await store.write(runtime, 'caregiver.avatar', x, (db) => {
        const { actorId } = runtime.session(x.familyId)
        const person = db.rosters[x.familyId].caregivers.find((c) => c.caregiverId === x.caregiverId)
        if (!person || person.memberRef !== actorId) throw new CommandError('FORBIDDEN')
        requireVersion(person.version, x.expectedVersion)
        person.avatar = x.avatar ?? undefined
        person.version++
        person.updatedAt = runtime.now().toISOString()
      })
      runtime.session(x.familyId)
      return rosterView(store.data, x.familyId, runtime.now().getTime())
    },
    'family.roster': (x) =>
      runtime.run(() => {
        runtime.session(x.familyId)
        return rosterView(store.data, x.familyId, runtime.now().getTime())
      }),
    'child.save': (x) => write('child.save', x),
    'caregiver.save': (x) => write('caregiver.save', x),
    'child.remove': (x) => write('child.remove', x),
    'caregiver.remove': (x) => write('caregiver.remove', x),
    'caregiver.bindSelf': (x) => write('caregiver.bindSelf', x)
  }
}
