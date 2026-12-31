import { introFor, preview } from '../../../../../cloudfunctions/family/roster/profile'
import { inviteDigest, requireVersion, type Handlers, type Input } from '@orange/contracts'
import {
  day,
  valid,
  active,
  manage,
  closeGeneral,
  openCard,
  join,
  decide,
  applyFor,
  general,
  type Household
} from '../../../../../cloudfunctions/family/invites/state'
import { digest, hex } from '../../../../../cloudfunctions/family/handoff/links'
import { clone, type Store, type Database } from './store'
import type { Runtime } from './runtime'
import { newId } from '../write'
import { reconcile } from './handoff'

export function home(db: Database, familyId: string): Household {
  return {
    familyId,
    profile: db.profiles?.[familyId],
    childrenVersion: db.childrenVersion?.[familyId],
    roster: db.rosters[familyId],
    members: db.memberships!,
    pending: db.invitations?.filter((i) => i.familyId === familyId),
    generalInvites: db.general?.filter((i) => i.familyId === familyId)
  }
}
export function expireApplications(store: Store, now: number) {
  if (
    !store.data.invitations?.some((i) => i.state === 'pending' && i.expiresAt <= now) &&
    !store.data.general?.some((i) => i.due && i.due <= now) &&
    !store.data.inviteAttempts?.some((r) => r.due && r.due <= now)
  )
    return
  const db = clone(store.data)
  for (const i of db.invitations ?? []) {
    if (i.state === 'pending' && i.expiresAt <= now) {
      i.state = 'expired'
      i.version++
      i.updatedAt = new Date(now).toISOString()
      delete i.intro
    }
  }
  for (const i of db.general ?? []) {
    if ((i.state === 'pending' || i.state === 'reviewing') && i.expiresAt <= now)
      closeGeneral(home(db, i.familyId), i, 'expired', now)
  }
  db.general = db.general?.filter((i) => !i.due || i.due > now)
  db.inviteAttempts = db.inviteAttempts?.filter((r) => !r.due || r.due > now)
  store.commit(db, '', false)
}
export function cancelGeneral(db: Database, x: Input<'invite.cancel'>, rt: Runtime) {
  const i = db.general?.find((j) => j.inviteId === x.inviteId)
  if (!i) return false
  valid(i.familyId === x.familyId && i.issuerId === rt.actor, 'FORBIDDEN')
  const at = rt.now().getTime()
  valid(active(i, at))
  requireVersion(i.version, x.expectedVersion)
  closeGeneral(home(db, x.familyId), i, 'cancelled', at)
  return true
}
type Action = 'invite.accept' | 'invite.join' | 'invite.apply' | 'invite.withdraw'
export function applications(store: Store, rt: Runtime): Partial<Handlers> {
  const now = () => rt.now().getTime()
  const admin = (id: string) => valid(rt.session(id).role === 'owner', 'FORBIDDEN')
  function locate(db: Database, ref: string) {
    const hash = inviteDigest(digest, ref)
    const i =
      db.invitations?.find((i) => i.refDigest === hash) ?? db.general?.find((i) => i.refDigest === hash)
    valid(i)
    const h = home(db, i.familyId)
    return { i, h, v: openCard(h, i, rt.actor, now()) }
  }
  const receive = (action: Action, x: Input<Action>) =>
    rt.run(
      () => {
        const db = clone(store.data),
          { i, h, v } = locate(db, x.inviteRef)
        const targeted = action === 'invite.join' || action === 'invite.accept'
        valid(targeted !== 'kind' in i)
        const key = digest(['accept', rt.actor, x.operationId]),
          signature = digest(action === 'invite.accept' ? x : [action, x])
        const attempts = (db.inviteAttempts ??= [])
        const old = attempts.find((r) => r.key === key)
        if (old) valid(old.signature === signature, 'IDEMPOTENCY_CONFLICT')
        const at = now()
        if (!('kind' in i)) {
          if (v.state === 'accepted') return i
          valid(!old && v.state === 'pending')
          requireVersion(i.version, x.expectedVersion)
          join(h, i, rt.actor, i.caregiverId, x as Input<'invite.join'>, at)
          reconcile(db, at)
        } else if ('requestedLabel' in x) {
          if (old) {
            valid(v.state === 'reviewing')
            return i
          }
          applyFor(h, i, rt.actor, x, at)
        } else {
          if (old && i.state === 'withdrawn' && i.endedFor === rt.actor) return i
          valid(v.state === 'reviewing')
          requireVersion(i.version, x.expectedVersion)
          closeGeneral(h, i, 'withdrawn', at)
        }
        attempts.push({ key, signature, due: at + day })
        store.commit(db, i.familyId)
        return i
      },
      true,
      'card'
    )
  return {
    'invite.createGeneral': async (x) => {
      admin(x.familyId)
      const actor = rt.actor,
        bytes = await rt.randomBytes()
      valid(bytes.length === 24 && actor === rt.actor, 'FORBIDDEN')
      const inviteRef = hex(bytes)
      const result = await store.write(rt, 'invite.createGeneral', x, (db) => {
        admin(x.familyId)
        requireVersion(0, x.expectedVersion)
        const id = newId(),
          hash = inviteDigest(digest, inviteRef)
        valid(
          !db.general?.some((i) => i.refDigest === hash) && !db.invitations?.some((i) => i.refDigest === hash)
        )
        const i = general(id, home(db, x.familyId), actor, id, hash, now())
        introFor(home(db, x.familyId), x.intro, true)
        i.intro = x.intro
        ;(db.general ??= []).push(i)
        return { inviteId: id, inviteRef, version: 1, expiresAt: i.expiresAt }
      })
      admin(x.familyId)
      valid(
        store.data.general?.some(
          (i) => i.inviteId === result.inviteId && i.state === 'pending' && active(i, now())
        )
      )
      return result
    },
    'invite.previewIntro': (x) =>
      rt.run(() => {
        admin(x.familyId)
        return preview(home(store.data, x.familyId))
      }),
    'invite.manage': (x) =>
      rt.run(() => {
        admin(x.familyId)
        const db = store.data
        const i = db.general?.find((i) => i.inviteId === x.inviteId)
        if (i) valid(i.issuerId === rt.actor, 'FORBIDDEN')
        return manage(home(db, x.familyId), now(), x.inviteId, i)
      }),
    'invite.decide': async (x) => {
      await store.write(rt, 'invite.decide', x, (db) => {
        admin(x.familyId)
        const i = db.general?.find((i) => i.inviteId === x.inviteId)
        valid(i && i.familyId === x.familyId && i.issuerId === rt.actor, 'FORBIDDEN')
        if (decide(home(db, x.familyId), i, x, now(), newId)) reconcile(db, now())
      })
      admin(x.familyId)
      const i = store.data.general?.find((i) => i.inviteId === x.inviteId && i.familyId === x.familyId)
      valid(i && (i.state === 'accepted' || i.state === 'rejected'))
      return { inviteId: i.inviteId, state: i.state, version: i.version }
    },
    'invite.inspect': (x) =>
      rt.run(
        () => {
          const { i, v } = locate(store.data, x.inviteRef)
          valid(!('kind' in i))
          return v.state === 'accepted' ? v : { state: 'pending' as const, version: i.version }
        },
        false,
        'card'
      ),
    'invite.open': (x) => rt.run(() => locate(store.data, x.inviteRef).v, false, 'card'),
    'invite.accept': async (x) => ({ familyId: (await receive('invite.accept', x)).familyId }),
    'invite.join': async (x) => ({ state: 'accepted', familyId: (await receive('invite.join', x)).familyId }),
    'invite.apply': async (x) => {
      const { version, expiresAt } = await receive('invite.apply', x)
      return { state: 'reviewing', version, expiresAt }
    },
    'invite.withdraw': async (x) => ({
      state: 'withdrawn',
      version: (await receive('invite.withdraw', x)).version
    })
  }
}
