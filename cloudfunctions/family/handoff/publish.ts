import { inspect } from '../activity/gate'
import { classify, requireVersion, type Input, type Task } from '@orange/contracts'
import { ensure, homeKey, key, member, randomId, type Home, type Tx, type Context } from '../core/cloudbase'
import { reference } from '../sources/commands'
import { find } from '../tasks/commands'
import { digest } from '../agent/receipts'
import { instruction, readChecked } from './instructions'
import { bundleKey, invalid, type Bundle } from './invalidate'
import { summary, windowFor, live, type Request } from './request'
import { refDigest } from './links'

export type Draft = {
  id: string
  kind: 'helpDraft'
  state: 'pending'
  due: number
  signature: string
  version: number
  text: string
  previous?: string
  request: Request
}
export const draftId = (ref: string) => key('helpDraft', refDigest(ref))
export const linkId = (ref: string) => key('helpLink', refDigest(ref))
export async function prepare(ctx: Context, x: Input<'help.prepare'>) {
  ensure(process.env.ORANGE_HELP !== 'off', 'UNAVAILABLE')
  return ctx.db.run(async (tx) => {
    await ctx.access(tx, x.familyId)
    const head = await tx.get<{ activityId?: string; familyId: string }>(x.taskId)
    if (head?.activityId && head.familyId === x.familyId) await tx.lockActivity?.(key('act', head.activityId))
    await tx.lockHome?.(homeKey(x.familyId))
    const h = await ctx.access(tx, x.familyId)
    const { task: t, activityId } = await find(tx, h, x.taskId)
    const activityGrants = activityId
      ? (await inspect({ key }, tx, activityId, t.taskId, ctx.actorId, h)).grants
      : undefined
    ensure(!activityId || activityGrants?.length, 'REQUEST_CHANGED')
    requireVersion(t.version, x.expectedVersion)
    const actor = ctx.actorId,
      generation = member(h, actor).membershipGeneration,
      now = ctx.now()
    const previous = t.handoffId ? await tx.get<Bundle>(bundleKey(t.handoffId)) : undefined
    if (previous?.request.state === 'taken') ensure(false, 'ALREADY_TAKEN')
    if (t.handoffId)
      ensure(
        previous && !invalid(previous, h, t, now) && previous.request.creatorMemberId === actor,
        'REQUEST_CHANGED'
      )
    const text = previous ? readChecked(previous.instructions, previous.request, now, actor) : x.instruction
    if (previous && x.instruction) ensure(text === x.instruction, 'REQUEST_CHANGED')
    const timing = windowFor(t, classify(t.title), now, x.accessUntil ?? previous?.request.accessUntil)
    if (previous) ensure(timing.accessUntil === previous.request.accessUntil, 'REQUEST_CHANGED')
    const previewRef = await reference(tx, actor, 'help', x.operationId)
    const id = draftId(previewRef),
      signature = digest([x, generation])
    const prior = await tx.get<Draft>(id)
    if (prior && activityGrants)
      ensure(
        prior.request.activityGrants?.some((k) => activityGrants.includes(k)),
        'REQUEST_CHANGED'
      )
    if (prior) ensure(prior.signature === signature && prior.due > now, 'IDEMPOTENCY_CONFLICT')
    const request: Request = prior?.request ?? {
      ...timing,
      activityGrants,
      requestId: randomId(),
      familyId: x.familyId,
      taskId: x.taskId,
      creatorMemberId: actor,
      creatorGeneration: generation,
      priorCaregiverId: t.responsibleCaregiverId,
      detailsVersion: t.detailsVersion ?? 0,
      assignmentVersion: t.assignmentVersion ?? 0,
      state: 'open',
      version: 1
    }
    if (!prior)
      await tx.insert(id, {
        id,
        kind: 'helpDraft',
        state: 'pending',
        due: Math.min(now + 600000, timing.respondUntil),
        text,
        version: t.version,
        signature,
        request,
        previous: t.handoffId
      } satisfies Draft)
    return { previewRef, summary: summary(request), instruction: text, version: t.version }
  })
}
export async function activate(ctx: Context, tx: Tx, h: Home, t: Task, x: Input<'help.activate'>, d: Draft) {
  const now = ctx.now(),
    r = d.request
  ensure(process.env.ORANGE_HELP !== 'off', 'UNAVAILABLE')
  ensure(
    r.creatorMemberId === ctx.actorId && r.creatorGeneration === member(h, ctx.actorId).membershipGeneration
  )
  ensure(
    d.due > now && live(r, now) && d.version === x.expectedVersion && !t.done && !t.stopped,
    'REQUEST_CHANGED'
  )
  const prior = t.handoffId ? await tx.get<Bundle>(bundleKey(t.handoffId)) : undefined
  if (prior?.request.state === 'taken') ensure(false, 'ALREADY_TAKEN')
  ensure(
    t.version === d.version + Number(!!prior && !d.previous) && (!d.previous || d.previous === t.handoffId),
    'REQUEST_CHANGED'
  )
  if (prior) {
    ensure(
      !invalid(prior, h, t, now) &&
        prior.request.creatorMemberId === ctx.actorId &&
        prior.request.accessUntil === r.accessUntil &&
        readChecked(prior.instructions, prior.request, now, ctx.actorId) === d.text,
      'REQUEST_CHANGED'
    )
  } else {
    ensure(
      !t.handoffId &&
        r.detailsVersion === (t.detailsVersion ?? 0) &&
        r.assignmentVersion === (t.assignmentVersion ?? 0),
      'REQUEST_CHANGED'
    )
    t.handoffId = r.requestId
    t.handoffVersion = (t.handoffVersion ?? 0) + 1
    t.version++
    t.updatedAt = new Date(now).toISOString()
    ;(h.handoffs ??= []).push(r.requestId)
  }
  const bundle: Bundle = prior ?? {
    kind: 'handoff',
    id: bundleKey(r.requestId),
    state: 'pending',
    due: r.respondUntil,
    request: r,
    responses: [],
    links: [],
    instructions: [instruction(r, d.text)],
    grants: []
  }
  const link = {
    refDigest: refDigest(x.previewRef),
    requestId: bundle.request.requestId,
    expiresAt: r.accessUntil,
    version: 1
  }
  bundle.links.push(link)
  await tx.insert(linkId(x.previewRef), {
    ...link,
    familyId: h.familyId,
    taskId: t.taskId,
    creator: ctx.actorId,
    generation: r.creatorGeneration
  })
  await tx.remove(d.id)
  return bundle
}
