import { introFor, preview } from '../roster/profile'
import {
  inviteDigest,
  requireVersion,
  type Handlers,
  type Invitation,
  type Membership,
  type Input
} from '@orange/contracts'
import {
  bump,
  member,
  key,
  ensure,
  homeKey,
  randomId,
  DuplicateKey,
  type Context,
  type Home,
  type Account,
  type Tx
} from '../core/cloudbase'
import { reference } from '../sources/commands'
import { digest } from '../agent/receipts'
import { retire, rosterView } from '../roster/commands'
import {
  day,
  active as valid,
  manage,
  general,
  openCard,
  closeGeneral,
  decide,
  applyFor,
  join,
  type Card,
  type GeneralInvite
} from './state'

const inviteKey = (hash: string) => key('invitation', hash)
const generalKey = (hash: string) => key('generalInvite', hash)
async function attach(ctx: Context, tx: Tx, joined: Membership) {
  const { actorId, familyId } = joined
  const a = await tx.get<Account>(actorId)
  ensure(a?.actorId === actorId, 'LINK_UNAVAILABLE')
  if (!a.familyIds.includes(familyId)) a.familyIds.push(familyId)
  await tx.put(actorId, a)
  await ctx.extensions.onMembership?.(tx, joined)
}
type Action = 'invite.join' | 'invite.accept' | 'invite.apply' | 'invite.withdraw'
export function invitations(ctx: Context): Partial<Handlers> {
  const { db, actorId, now, write } = ctx
  const owner = (h: Home) => ensure(member(h, actorId).role === 'owner')
  async function find(tx: Tx, ref: string, lock = false) {
    const hash = inviteDigest(digest, ref)
    let id = inviteKey(hash)
    let lookup = await tx.get<Card>(id)
    if (!lookup) {
      id = generalKey(hash)
      lookup = await tx.get<Card>(id)
    }
    ensure(lookup?.refDigest === hash, 'LINK_UNAVAILABLE')
    if (lock) {
      await tx.lockHome?.(homeKey(lookup.familyId))
      await tx.lockAccount?.(actorId)
      ensure((await tx.get<Account>(actorId))?.actorId === actorId, 'LINK_UNAVAILABLE')
    }
    const i = lock ? await tx.get<Card>(id) : lookup
    const h = await tx.get<Home>(homeKey(lookup.familyId))
    ensure(
      i && h && i.refDigest === hash && h.familyId === lookup.familyId && i.familyId === h.familyId,
      'LINK_UNAVAILABLE'
    )
    return { id, i, h }
  }
  async function own(tx: Tx, h: Home, id: string) {
    const ref = await reference(tx, actorId, 'general', id)
    const doc = await tx.get<GeneralInvite>(generalKey(inviteDigest(digest, ref)))
    ensure(doc?.issuerId === actorId && doc.familyId === h.familyId && doc.inviteId === id, 'FORBIDDEN')
    return doc
  }
  async function receive(action: Action, x: Input<Action>) {
    const run = () =>
      db.run(async (tx) => {
        const { id, i, h } = await find(tx, x.inviteRef, true)
        const at = now(),
          view = openCard(h, i, actorId, at)
        const targeted = action === 'invite.accept' || action === 'invite.join'
        ensure(targeted !== 'kind' in i, 'LINK_UNAVAILABLE')
        const rid = key('accept', actorId, x.operationId)
        const signature = digest(action === 'invite.accept' ? x : [action, x])
        const old = await tx.get<{ signature: string; due?: number }>(rid)
        const prior = old && (!old.due || old.due > at)
        if (prior) ensure(old.signature === signature, 'IDEMPOTENCY_CONFLICT')
        if (!('kind' in i)) {
          if (view.state === 'accepted') return i
          ensure(!prior && view.state === 'pending', 'LINK_UNAVAILABLE')
          requireVersion(i.version, x.expectedVersion)
          await attach(ctx, tx, join(h, i, actorId, i.caregiverId, x as Input<'invite.join'>, at))
        } else if ('requestedLabel' in x) {
          if (prior) {
            ensure(view.state === 'reviewing', 'LINK_UNAVAILABLE')
            return i
          }
          applyFor(h, i, actorId, x, at)
        } else {
          if (prior && i.state === 'withdrawn' && i.endedFor === actorId) return i
          ensure(view.state === 'reviewing', 'LINK_UNAVAILABLE')
          requireVersion(i.version, x.expectedVersion)
          closeGeneral(h, i, 'withdrawn', at)
        }
        await tx.put(id, i)
        const receipt = { id: rid, kind: 'receipt', state: 'pending', due: at + day, signature }
        if (old) await tx.put(rid, receipt)
        else await tx.insert(rid, receipt)
        await bump(tx, h, targeted)
        return i
      })
    try {
      return await run()
    } catch (e) {
      if (e instanceof DuplicateKey) return run()
      throw e
    }
  }
  return {
    'invite.create': (x) =>
      write('invite.create', x, async (tx, h, prior) => {
        owner(h)
        const id = prior?.resultId ?? randomId(),
          inviteRef = await reference(tx, actorId, 'invite', id)
        const live = (h.pending ?? []).filter((i) => valid(i, now()))
        if (prior)
          ensure(
            live.some((i) => i.inviteId === id),
            'LINK_UNAVAILABLE'
          )
        else {
          const c = h.roster.caregivers.find((c) => c.caregiverId === x.caregiverId)
          ensure(c && !c.memberRef && !live.some((i) => i.caregiverId === x.caregiverId))
          requireVersion(c.version, x.expectedVersion)
          introFor(h, x.intro, true)
          const i: Invitation = {
            intro: x.intro,
            inviteId: id,
            familyId: h.familyId,
            refDigest: inviteDigest(digest, inviteRef),
            caregiverId: c.caregiverId,
            state: 'pending',
            version: 1,
            expiresAt: now() + 86400000,
            updatedAt: new Date(now()).toISOString()
          }
          h.pending = [...live, i]
          await tx.put(inviteKey(i.refDigest), i)
        }
        return { value: { inviteId: id, inviteRef, version: 1 }, id, changed: !prior, agent: false }
      }),
    'invite.createGeneral': (x) =>
      write('invite.createGeneral', x, async (tx, h, prior) => {
        owner(h)
        requireVersion(0, x.expectedVersion)
        const id = prior?.resultId ?? randomId(),
          inviteRef = await reference(tx, actorId, 'general', id)
        const hash = inviteDigest(digest, inviteRef)
        const i = prior ? await own(tx, h, id) : general(generalKey(hash), h, actorId, id, hash, now())
        ensure(i.state === 'pending' && valid(i, now()), 'LINK_UNAVAILABLE')
        if (!prior) {
          introFor(h, x.intro, true)
          i.intro = x.intro
          await tx.insert(i.id, i)
        }
        return {
          id,
          value: { inviteId: id, inviteRef, version: 1, expiresAt: i.expiresAt },
          changed: !prior,
          agent: false
        }
      }),
    'invite.previewIntro': (x) =>
      db.run(async (tx) => {
        const h = await ctx.access(tx, x.familyId)
        owner(h)
        return preview(h)
      }),
    'invite.manage': (x) =>
      db.run(async (tx) => {
        const h = await ctx.access(tx, x.familyId)
        owner(h)
        const i =
          x.inviteId && !h.pending?.some((p) => p.inviteId === x.inviteId)
            ? await own(tx, h, x.inviteId)
            : undefined
        return manage(h, now(), x.inviteId, i)
      }),
    'invite.cancel': (x) =>
      write('invite.cancel', x, async (tx, h, prior) => {
        owner(h)
        if (!prior) {
          const i = h.pending?.find((p) => p.inviteId === x.inviteId)
          if (i) {
            ensure(valid(i, now()), 'LINK_UNAVAILABLE')
            requireVersion(i.version, x.expectedVersion)
            h.pending = h.pending!.filter((p) => p.inviteId !== i.inviteId)
            await tx.remove(inviteKey(i.refDigest))
          } else {
            ensure(
              h.generalInvites?.some((p) => p.inviteId === x.inviteId),
              'LINK_UNAVAILABLE'
            )
            const g = await own(tx, h, x.inviteId)
            ensure(valid(g, now()), 'LINK_UNAVAILABLE')
            requireVersion(g.version, x.expectedVersion)
            closeGeneral(h, g, 'cancelled', now())
            await tx.put(g.id, g)
          }
        }
        return { value: rosterView(h, now()), id: x.inviteId, changed: !prior, agent: false }
      }),
    'invite.decide': (x) =>
      write('invite.decide', x, async (tx, h, prior) => {
        owner(h)
        const i = await own(tx, h, x.inviteId)
        if (!prior) {
          if (i.applicantId && x.decision.kind !== 'reject') await tx.lockAccount?.(i.applicantId)
          const joined = decide(h, i, x, now(), randomId)
          if (joined) await attach(ctx, tx, joined)
          await tx.put(i.id, i)
        }
        const state = i.state
        ensure(state === 'accepted' || state === 'rejected', 'LINK_UNAVAILABLE')
        return {
          id: i.inviteId,
          value: { inviteId: i.inviteId, state, version: i.version },
          changed: !prior,
          agent: state === 'accepted'
        }
      }),
    'invite.open': (x) =>
      db.run(async (tx) => {
        const { i, h } = await find(tx, x.inviteRef)
        return openCard(h, i, actorId, now())
      }),
    'invite.inspect': (x) =>
      db.run(async (tx) => {
        const { i, h } = await find(tx, x.inviteRef)
        ensure(!('kind' in i), 'LINK_UNAVAILABLE')
        const v = openCard(h, i, actorId, now())
        return v.state === 'accepted' ? v : { state: 'pending' as const, version: i.version }
      }),
    'invite.accept': async (x) => ({ familyId: (await receive('invite.accept', x)).familyId }),
    'invite.join': async (x) => ({ state: 'accepted', familyId: (await receive('invite.join', x)).familyId }),
    'invite.apply': async (x) => {
      const { version, expiresAt } = await receive('invite.apply', x)
      return { state: 'reviewing', version, expiresAt }
    },
    'invite.withdraw': async (x) => ({
      state: 'withdrawn',
      version: (await receive('invite.withdraw', x)).version
    }),
    'member.remove': (x) =>
      write('member.remove', x, async (tx, h, prior) => {
        owner(h)
        if (!prior) {
          const c = h.roster.caregivers.find((c) => c.caregiverId === x.caregiverId)
          ensure(c?.memberRef)
          requireVersion(c.version, x.expectedVersion)
          const m = member(h, c.memberRef)
          ensure(m.role !== 'owner' && m.caregiverId === x.caregiverId)
          await tx.lockAccount?.(c.memberRef)
          const a = await tx.get<Account>(c.memberRef)
          ensure(a)
          a.familyIds = a.familyIds.filter((f) => f !== h.familyId)
          if (a.familyId === h.familyId) a.familyId = a.familyIds[0]
          m.state = 'removed'
          m.version++
          m.updatedAt = new Date(now()).toISOString()
          delete m.caregiverId
          await tx.put(m.actorId, a)
          await retire(tx, h, x.caregiverId, false, now(), m.actorId)
          await ctx.extensions.onMembership?.(tx, m)
        }
        return { value: rosterView(h, now()), id: x.caregiverId, changed: !prior }
      })
  }
}
