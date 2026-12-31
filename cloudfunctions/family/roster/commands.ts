import { summary, editSelf, editProfile, protectPhoto } from './profile'
import { identityView, createSelf, skipIdentity } from './identity'
import { queueCleanup } from '../agent/memory'
import { requireVersion, type Handlers, type Input, type Roster, type Task } from '@orange/contracts'
import { ensure, homeKey, member, randomId, key, type Context, type Home, type Tx } from '../core/cloudbase'

export type Removal = {
  id: string
  kind: 'retire'
  state: 'pending'
  due: number
  familyId: string
  child: boolean
  personId: string
  actorId?: string
}
export async function retire(
  tx: Tx,
  h: Home,
  personId: string,
  child: boolean,
  now: number,
  actorId?: string
) {
  if (child) h.roster.children = h.roster.children.filter((c) => c.childId !== personId)
  else h.roster.caregivers = h.roster.caregivers.filter((c) => c.caregiverId !== personId)
  await queueCleanup(tx, h, now)
  const id = key('retire', h.familyId, personId)
  await tx.put(id, {
    id,
    kind: 'retire',
    state: 'pending',
    due: now,
    familyId: h.familyId,
    personId,
    child,
    actorId
  } satisfies Removal)
}
// 身份和名单先失效。维护作业尚未清理旧行时，所有读取、修改和提醒依旧使用最新名单。
export function currentTask(h: Home, t: Task) {
  if (t.childId && !h.roster.children.some((c) => c.childId === t.childId)) {
    delete t.childId
    t.detailsVersion = (t.detailsVersion ?? 0) + 1
    t.version++
  }
  const invalid = [t.plannedCaregiverId, t.responsibleCaregiverId].some(
    (id) => id && !h.roster.caregivers.some((c) => c.caregiverId === id)
  )
  if (invalid) {
    delete t.plannedCaregiverId
    delete t.responsibleCaregiverId
    delete t.assignmentSource
    t.assignmentState = 'unassigned'
    t.manualLock = true
    t.assignmentVersion = (t.assignmentVersion ?? 0) + 1
    t.version++
  }
  return t
}
export function rosterView(h: Home, now: number): Roster {
  return {
    ...h.roster,
    caregivers: h.roster.caregivers.map((c) => {
      const link = h.pending?.find((i) => i.caregiverId === c.caregiverId && i.expiresAt > now)
      return link ? { ...c, invite: { inviteId: link.inviteId, version: link.version } } : c
    })
  }
}
type Mutation =
  | 'child.save'
  | 'child.remove'
  | 'caregiver.save'
  | 'caregiver.avatar'
  | 'caregiver.remove'
  | 'caregiver.bindSelf'
export function rosters(ctx: Context): Partial<Handlers> {
  const { actorId, db, access, write, now } = ctx
  function change(action: Mutation, x: Input<Mutation>) {
    return write(action, x, async (tx, h, prior) => {
      const m = member(h, actorId),
        { familyId, expectedVersion } = x
      const { children, caregivers } = h.roster
      ensure(m.role === 'owner' || action === 'caregiver.avatar')
      if (prior) return { value: rosterView(h, now()), id: prior.resultId }
      const updatedAt = new Date(now()).toISOString()
      const base = { familyId, version: expectedVersion + 1, updatedAt }
      const photo = 'avatar' in x && x.avatar !== undefined ? { avatar: x.avatar ?? undefined } : {}
      let id: string
      if ('childId' in x || 'nickname' in x) {
        const child = children.find((c) => c.childId === x.childId)
        ensure(!x.childId || child)
        requireVersion(child?.version ?? 0, expectedVersion)
        if (!('nickname' in x) || child?.nickname !== x.nickname)
          h.childrenVersion = (h.childrenVersion ?? 0) + 1
        id = child?.childId ?? randomId()
        if ('nickname' in x) {
          if (child) Object.assign(child, base, photo, { nickname: x.nickname })
          else children.push({ ...base, ...photo, childId: id, nickname: x.nickname, state: 'active' })
        } else await retire(tx, h, id, true, now())
      } else {
        const c = caregivers.find((c) => c.caregiverId === x.caregiverId)
        ensure(!x.caregiverId || c)
        requireVersion(c?.version ?? 0, expectedVersion)
        id = c?.caregiverId ?? randomId()
        ensure(!h.pending?.some((i) => i.caregiverId === id && i.expiresAt > now()))
        if ('label' in x) {
          protectPhoto(c, actorId, x.avatar)
          if (c) Object.assign(c, base, photo, { label: x.label })
          else caregivers.push({ ...base, ...photo, caregiverId: id, label: x.label })
        } else {
          ensure(c)
          if (action === 'caregiver.avatar') {
            ensure(c.memberRef === actorId)
            Object.assign(c, base, photo)
          } else {
            ensure(!c.memberRef)
            if (action === 'caregiver.bindSelf') {
              ensure(!m.caregiverId && !caregivers.some((p) => p.memberRef === actorId))
              m.version++
              m.updatedAt = updatedAt
              m.caregiverId = id
              Object.assign(c, base, { memberRef: actorId })
            } else await retire(tx, h, id, false, now())
          }
        }
      }
      return { value: rosterView(h, now()), id, changed: true }
    })
  }
  return {
    'family.directory': (x) =>
      db.run(async (tx) => {
        await access(tx, x.familyId)
        const account = await tx.get<import('../core/cloudbase').Account>(actorId)
        ensure(account)
        const result = []
        for (const id of new Set(account.familyIds)) {
          const h = await tx.get<Home>(homeKey(id))
          if (
            h?.familyId === id &&
            h.members.some((m) => m.actorId === actorId && m.familyId === id && m.state === 'active')
          )
            result.push(summary(id, result.length + 1, h.profile))
        }
        return result
      }),
    'family.profile': (x) => db.run(async (tx) => (await access(tx, x.familyId)).profile ?? { version: 0 }),
    'family.saveProfile': (x) =>
      write('family.saveProfile', x, async (tx, h, prior) => {
        ensure(member(h, actorId).role === 'owner')
        if (!prior) h.profile = editProfile(h.profile, x)
        return { id: h.familyId, value: h.profile ?? { version: 0 }, changed: !prior, agent: false }
      }),
    'caregiver.profile': (x) =>
      write('caregiver.profile', x, async (tx, h, prior) => {
        ensure(member(h, actorId).caregiverId === x.caregiverId)
        if (!prior)
          editSelf(
            h.roster.caregivers.find((c) => c.caregiverId === x.caregiverId),
            actorId,
            x,
            now()
          )
        return { id: x.caregiverId, value: rosterView(h, now()), changed: !prior, agent: false }
      }),
    'family.identity': (x) =>
      db.run(async (tx) => {
        const h = await access(tx, x.familyId)
        return identityView(member(h, actorId), h.roster, h.identityPrompt)
      }),
    'family.skipIdentity': (x) =>
      write('family.skipIdentity', x, async (tx, h, prior) => {
        const m = member(h, actorId)
        if (!prior) {
          skipIdentity(m, x.expectedVersion, now())
          h.identityPrompt = 'skipped'
        }
        return {
          value: identityView(m, h.roster, h.identityPrompt),
          id: actorId,
          changed: !prior,
          agent: false
        }
      }),
    'caregiver.createSelf': (x) =>
      write('caregiver.createSelf', x, async (tx, h, prior) => {
        const id = prior?.resultId ?? createSelf(member(h, actorId), h.roster, x, randomId(), now())
        return { value: rosterView(h, now()), id, changed: !prior }
      }),
    'family.roster': (x) => db.run(async (tx) => rosterView(await access(tx, x.familyId), now())),
    'child.save': (x) => change('child.save', x),
    'child.remove': (x) => change('child.remove', x),
    'caregiver.save': (x) => change('caregiver.save', x),
    'caregiver.avatar': (x) => change('caregiver.avatar', x),
    'caregiver.remove': (x) => change('caregiver.remove', x),
    'caregiver.bindSelf': (x) => change('caregiver.bindSelf', x)
  }
}
