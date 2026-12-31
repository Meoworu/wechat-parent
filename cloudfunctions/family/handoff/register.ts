import { inspect } from '../activity/gate'
import {
  helpInputs,
  requireVersion,
  type HelpAction,
  type Handlers,
  type Input,
  type Output
} from '@orange/contracts'
import { member, ensure, key, randomId, bump, homeKey, type Context, type Home } from '../core/cloudbase'
import { find } from '../tasks/commands'
import { invalidate } from '../reminders/commands'
import { handoffChanged } from '../agent/assignment'
import { digest } from '../agent/receipts'
import { grant, winner } from './grants'
import { bundleKey, invalid, end, person, progress, type Bundle } from './invalidate'
import { draftId, linkId, prepare, activate, type Draft } from './publish'
import { allowed, manages } from './guards'
import { answer, mine, matches, offer, publicCard, validOffers } from './responses'
import { summary } from './request'
import { readChecked } from './instructions'
import { setDone } from './task-link'

type Action = Exclude<HelpAction, 'help.prepare'>
type Call = { [K in Action]: { action: K; input: Input<K> } }[Action]
type Receipt = {
  requestId: string
  taskId: string
  familyId: string
  generation?: number
  signature: string
  due: number
}
type Locator = { familyId: string; taskId: string; requestId: string; creator: string; generation: number }
export function help(ctx: Context): Partial<Handlers> {
  const actor = ctx.actorId
  const run = (call: Call) =>
    ctx.db.run(async (tx) => {
      const x = call.input
      const ref = 'previewRef' in x ? x.previewRef : 'ref' in x ? x.ref : undefined
      const lid = ref && (await tx.get<Locator>(linkId(ref)))
      const draft = 'previewRef' in x ? await tx.get<Draft>(draftId(x.previewRef)) : undefined
      const peek = 'requestId' in x ? await tx.get<Bundle>(bundleKey(x.requestId)) : undefined
      const familyId = 'familyId' in x ? x.familyId : (lid && lid.familyId) || draft?.request.familyId
      ensure(familyId, 'LINK_UNAVAILABLE')
      const taskId =
        'taskId' in x ? x.taskId : (lid && lid.taskId) || draft?.request.taskId || peek?.request.taskId
      ensure(taskId, 'LINK_UNAVAILABLE')
      const personal = !!ref && !('previewRef' in x)
      if (!personal) await ctx.access(tx, familyId)
      const head = await tx.get<{ activityId?: string; familyId: string }>(taskId)
      if (head?.activityId && head.familyId === familyId) await tx.lockActivity?.(key('act', head.activityId))
      await tx.lockHome?.(homeKey(familyId))
      const h = personal ? await tx.get<Home>(homeKey(familyId)) : await ctx.access(tx, familyId)
      ensure(h && h.familyId === familyId, 'LINK_UNAVAILABLE')
      const generation = personal ? undefined : member(h, actor).membershipGeneration
      const row = await find(tx, h, taskId),
        t = row.task
      const requestId = 'requestId' in x ? x.requestId : (lid && lid.requestId) || t.handoffId
      let b = requestId ? await tx.get<Bundle>(bundleKey(requestId)) : undefined
      if (b) ensure(b.request.familyId === familyId && b.request.taskId === taskId, 'LINK_UNAVAILABLE')
      if (row.activityId) {
        const grants = (await inspect({ key }, tx, row.activityId, t.taskId, actor, h)).grants
        const prior = (draft ?? b)?.request.activityGrants
        ensure(
          grants.length && (!prior || prior.some((k) => grants.includes(k))),
          personal ? 'LINK_UNAVAILABLE' : 'REQUEST_CHANGED'
        )
      }
      const now = ctx.now()
      const rid = 'operationId' in x && x.operationId ? key('helpReceipt', actor, x.operationId) : undefined
      const prev = rid ? await tx.get<Receipt>(rid) : undefined
      const recorded =
        !!prev &&
        prev.due > now &&
        prev.familyId === familyId &&
        prev.taskId === t.taskId &&
        (personal ? prev.requestId === requestId : prev.generation === generation)
      const signature = digest(call)
      if (prev && prev.due > now && call.action !== 'help.status')
        ensure(recorded && prev.signature === signature, 'IDEMPOTENCY_CONFLICT')
      const save = async <T>(value: T, first = false) => {
        ensure(b && rid)
        if (first) await tx.insert(b.id, b)
        else await tx.put(b.id, b)
        await tx.put(t.taskId, row)
        await bump(tx, h, false)
        const receipt = {
          kind: 'receipt',
          state: 'pending',
          id: rid,
          due: now + 86400000,
          signature,
          taskId,
          familyId,
          generation,
          requestId: b.request.requestId
        }
        if (prev) await tx.put(rid, receipt)
        else await tx.insert(rid, receipt)
        return value
      }
      if (call.action === 'help.activate') {
        if (recorded) {
          ensure(
            lid &&
              lid.creator === actor &&
              lid.generation === generation &&
              b &&
              !invalid(b, h, t, now) &&
              b.request.state === 'open',
            'REQUEST_CHANGED'
          )
          return { ref: call.input.previewRef }
        }
        ensure(!lid && draft, 'LINK_UNAVAILABLE')
        const first = !t.handoffId
        b = await activate(ctx, tx, h, t, call.input, draft)
        return save({ ref: call.input.previewRef }, first)
      }
      if (call.action === 'help.status') {
        if (personal) {
          ensure(b && lid, 'LINK_UNAVAILABLE')
          const r = b.request,
            p = mine(b.responses, r, actor)
          if (
            !p ||
            invalid(b, h, t, now) ||
            !matches(h.members, r, p) ||
            (r.state === 'taken' && p.state !== 'accepted')
          )
            return { state: 'ended', recorded }
          return {
            state: r.state === 'taken' ? 'taken' : p.state === 'offered' ? 'offered' : 'open',
            recorded
          }
        }
        if (!b || invalid(b, h, t, now)) return { state: t.done ? 'done' : b ? 'ended' : 'idle', recorded }
        return { state: b.request.state, progress: progress(h, t, b, actor, now), recorded }
      }
      ensure(b, 'LINK_UNAVAILABLE')
      const r = b.request
      if (recorded && (call.action === 'help.revoke' || call.action === 'help.quit'))
        return { state: 'ended' }
      if (recorded && call.action === 'help.complete' && r.state === 'done') return { state: 'done' }
      ensure(!invalid(b, h, t, now), personal ? 'LINK_UNAVAILABLE' : 'REQUEST_CHANGED')
      const p = mine(b.responses, r, actor)
      const authorized = () => {
        const selected = winner(h.members, r, t, p, b!.grants, now)
        ensure(selected, 'LINK_UNAVAILABLE')
        return selected
      }
      const card = () => publicCard(r, p && matches(h.members, r, p) ? p : undefined)
      switch (call.action) {
        case 'help.open':
          if (r.state === 'taken') {
            authorized()
            return { ...summary(r), actions: ['detail'] }
          }
          return card()
        case 'help.detail': {
          const selected = authorized()
          if (selected.respondentRole === 'member') return { status: 'member', familyId, taskId }
          const g = b.grants.find((g) => g.actorId === actor && g.state === 'active')
          ensure(g, 'LINK_UNAVAILABLE')
          return {
            status: 'taken',
            instruction: readChecked(b.instructions, r, now, actor, selected.actorId),
            accessUntil: summary(r).accessUntil,
            remainingMs: r.accessUntil - now,
            version: r.version,
            grantVersion: g.version,
            actions: ['complete', 'quit']
          }
        }
        case 'help.respond': {
          ensure(r.state === 'open', 'LINK_UNAVAILABLE')
          if (recorded) {
            ensure(p && matches(h.members, r, p), 'REQUEST_CHANGED')
            return card()
          }
          answer(h.members, b.responses, r, actor, now, call.input.displayAlias, call.input.willing, randomId)
          return save(publicCard(r, mine(b.responses, r, actor)))
        }
        case 'help.withdraw':
          ensure(
            p && p.responseId === call.input.responseId && matches(h.members, r, p) && r.state === 'open',
            'LINK_UNAVAILABLE'
          )
          if (recorded) return card()
          ensure(p.state === 'offered' && p.version === call.input.expectedVersion, 'REQUEST_CHANGED')
          p.state = 'withdrawn'
          p.version++
          return save(card())
        case 'help.review': {
          ensure(allowed(person(h, actor), r, !!p))
          ensure(r.state === 'open', 'REQUEST_CHANGED')
          const list = validOffers(h.members, b.responses, r)
          return {
            version: r.version,
            detailsVersion: r.detailsVersion,
            changed: list.changed,
            offers: list.valid.map((v) => ({ ...offer(v), displayAlias: v.displayAlias }))
          }
        }
        case 'help.reject':
        case 'help.confirm': {
          ensure(allowed(person(h, actor), r, !!p))
          if (recorded) return { state: r.state }
          ensure(r.state === 'open', 'ALREADY_TAKEN')
          const y = call.input
          const selected = b.responses.find((v) => v.responseId === y.responseId)
          ensure(
            selected &&
              selected.version === y.responseVersion &&
              selected.state === 'offered' &&
              matches(h.members, r, selected) &&
              r.version === y.expectedVersion &&
              r.detailsVersion === y.detailsVersion,
            'REQUEST_CHANGED'
          )
          selected.version++
          if (call.action === 'help.reject') {
            selected.state = 'rejected'
            return save({ state: 'open' })
          }
          ensure(
            call.input.verified && call.input.matchCode === selected.matchCode && selected.actorId !== actor
          )
          const caregiver = h.roster.caregivers.find((c) => c.memberRef === selected.actorId)
          if (selected.respondentRole === 'member') ensure(caregiver, 'REQUEST_CHANGED')
          selected.state = 'accepted'
          r.state = 'taken'
          r.winnerResponseId = selected.responseId
          r.version++
          b.due = r.accessUntil
          if (selected.respondentRole === 'external') b.grants.push(grant(r, selected))
          delete t.plannedCaregiverId
          t.responsibleCaregiverId = selected.respondentRole === 'member' ? caregiver!.caregiverId : undefined
          t.assignmentVersion = ++r.assignmentVersion
          t.assignmentState = 'confirmed'
          t.assignmentSource = 'handoff'
          t.temporary = true
          t.manualLock = true
          t.updatedAt = new Date(now).toISOString()
          t.version++
          await invalidate(tx, taskId, now)
          ctx.extensions.onChange(t, 'assignment')
          return save({ state: 'taken' })
        }
        case 'help.complete':
          ensure(
            authorized().respondentRole === 'external' &&
              b.grants.some(
                (g) => g.actorId === actor && g.version === call.input.expectedVersion && g.state === 'active'
              ),
            'LINK_UNAVAILABLE'
          )
          Object.assign(t, setDone(t, true, t.doneVersion, new Date(now).toISOString()))
          await handoffChanged(tx, t)
          await end(tx, h, t, b, 'completed', now)
          ctx.extensions.onChange(t, 'completed')
          return save({ state: 'done' })
        case 'help.quit':
        case 'help.revoke':
          if (call.action === 'help.revoke') ensure(manages(person(h, actor), r))
          else {
            const helper = authorized()
            ensure(personal || helper.respondentRole === 'member')
          }
          requireVersion(r.version, call.input.expectedVersion)
          await end(tx, h, t, b, call.action === 'help.quit' ? 'quit' : 'revoked', now)
          return save({ state: 'ended' })
      }
    })
  const handlers = Object.fromEntries(
    Object.keys(helpInputs)
      .filter((k) => k !== 'help.prepare')
      .map((action) => [action, (input: Input<Action>) => run({ action, input } as Call)])
  )
  return { ...handlers, 'help.prepare': (x) => prepare(ctx, x) }
}
