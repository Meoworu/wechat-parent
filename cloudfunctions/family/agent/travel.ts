import {
  suggestionCheck,
  type Suggestion,
  type Trip,
  type Notice,
  type Task,
  type Travel,
  type Handlers,
  type Forecast,
  taskInstant,
  requireVersion
} from '@orange/contracts'
import { instant, travelSuggestions, conflicts, depart } from '@orange/family-agent'
import { type Tx, type Home, key, randomId, type Context, ensure, member } from '../core/cloudbase'
import { find, type Row } from '../tasks/commands'
import { inspect } from '../activity/gate'
import { change } from './policy'
import { ready, checkChild } from './preparation'
export function taskNotice(t: Task): Notice {
  const f = t.sourceFacts
  return {
    title: t.title,
    items: [
      { title: t.title, kind: f?.kind ?? 'item', date: f?.date, time: f?.time, place: f?.place },
      ...(t.checklist ?? [])
        .filter((i) => !i.privateNote)
        .map((i) => ({ kind: 'item' as const, title: i.title, date: i.date }))
    ]
  }
}
export async function planTravel(
  ctx: Context,
  familyId: string,
  notice: Notice,
  trip: Trip,
  revision: number,
  childId?: string,
  caregiverId?: string,
  taskId?: string
): Promise<Travel> {
  const now = ctx.now()
  const result: Travel = { revision, trip, weather: 'skipped', evidence: [], decisions: [], conflicts: [] }
  const meetings = notice.items.filter((r) => r.kind === 'meeting')
  if (meetings.length !== 1 || process.env.ORANGE_TRAVEL === 'off') return result
  const { date, time, place } = meetings[0]
  if (!date || !time || (trip.date && trip.date !== date)) return result
  result.trip = { ...trip, date }
  const text = [notice.title, ...notice.items.map((r) => r.title)].join('，')
  if (/线上提交|网上提交|视频会议/.test(text)) return result
  const at = instant(date, time)
  const leave = depart(date, time, trip.minutes, now).leave
  const start = leave ? instant(leave.date, leave.time) : at
  const end = trip.endTime ? instant(date, trip.endTime) : at
  ensure(end >= at, 'INVALID_INPUT')
  const inRange = at > now && instant(date, '00:00') - now <= 6 * 86400000
  const outside = /春游|秋游|户外|野餐|公园|观鸟|徒步|远足|爬山|运动会|研学|郊游/.test(text)
  const wants: { area: string; hours: boolean; date: string }[] = []
  if (place && outside && inRange && trip.area) {
    wants.push({ area: trip.area, date, hours: at - now <= 86400000 })
    if (leave && trip.origin && trip.origin !== trip.area)
      wants.push({ area: trip.origin, date: leave.date, hours: start - now <= 86400000 })
  }
  let rows: Forecast[] = []
  if (wants.length) {
    const raw = ctx.extensions.weather
      ? await ctx.extensions.weather(familyId, ctx.actorId, wants).catch(() => [])
      : []
    rows = raw.filter(
      (r) =>
        wants.some((w) => w.date === r.date && w.area === r.area) &&
        r.updatedAt <= now &&
        now - r.updatedAt <= (r.precision === 'day' ? 12 : 3) * 3600000 &&
        (r.precision === 'day' ||
          (r.hour !== undefined &&
            r.hour >= new Date((r.area === trip.area ? at : start) + 28800000).getUTCHours() &&
            r.hour <= new Date((r.area === trip.area ? end : start) + 28800000).getUTCHours()))
    )
    const seen = new Set<string>()
    for (const { area, date, precision, updatedAt, source } of rows)
      if (!seen.has(area + precision)) {
        seen.add(area + precision)
        result.evidence.push({ area, date, precision, updatedAt, source })
      }
    result.weather = rows.some((r) => r.area === trip.area) ? 'available' : 'unavailable'
  }
  const out = travelSuggestions(
    trip,
    date,
    time,
    now,
    rows.filter((r) => r.area === trip.area),
    text,
    childId
  )
  result.decisions = out.decisions
  result.late = out.late
  if (leave && trip.origin && trip.origin !== trip.area) {
    const origin = rows.filter((r) => r.area === trip.origin)
    const departure = travelSuggestions(trip, date, time, now, origin, text, childId)
    for (const d of departure.decisions)
      if (d.action === 'rain' && !result.decisions.some((s) => s.action === d.action))
        result.decisions.push({ ...d, reason: '出发地可能有雨' })
  }
  if (caregiverId) {
    const rows = await ctx.db.query<Row>({ kind: 'task', familyId })
    result.conflicts = conflicts(
      familyId,
      caregiverId,
      start,
      rows.flatMap(({ task: t }) => {
        const at = taskInstant(t)
        const id = t.responsibleCaregiverId ?? t.plannedCaregiverId
        return at && id && !t.done && !t.stopped && t.taskId !== taskId
          ? [{ familyId: t.familyId, at, caregiverId: id, title: t.title }]
          : []
      })
    )
  }
  return result
}
type TripReview = {
  actor: string
  generation: number
  familyId: string
  due: number
  revision: number
  taskId?: string
  copyId?: string
  trip: Trip
  decisions: Suggestion[]
  version?: number
}
export async function tripReview(ctx: Context, tx: Tx, h: Home, ref: string) {
  const r = await tx.get<TripReview>(key('tripReview', ref))
  ensure(
    r &&
      r.actor === ctx.actorId &&
      r.familyId === h.familyId &&
      r.generation === member(h, ctx.actorId).membershipGeneration
  )
  ensure(r.due > ctx.now() && r.revision === h.agentRevision, 'STALE_VERSION')
  return r
}
export function travel(ctx: Context): Partial<Handlers> {
  return {
    'preparation.confirmTrip': (x) =>
      ctx.write('preparation.confirmTrip', x, async (tx, h, prior) => {
        const row = await find(tx, h, x.taskId),
          t = row.task
        if (prior) return { id: x.taskId, value: undefined }
        ensure(!t.done, 'STALE_VERSION')
        if (row.activityId)
          ensure(
            (await inspect({ key }, tx, row.activityId, t.taskId, ctx.actorId, h)).view.state === 'current',
            'REQUEST_CHANGED'
          )
        const r = await tripReview(ctx, tx, h, x.reviewRef)
        ensure(
          r.taskId === x.taskId && r.version === t.version && x.expectedVersion === t.version,
          'STALE_VERSION'
        )
        const items = (t.checklist ??= [])
        for (const d of r.decisions) {
          const next = suggestionCheck(d)
          const old = items.find((i) => i.itemId === next.itemId)
          if (old) {
            if (!old.done && old.privateNote) Object.assign(old, next, { doneVersion: old.doneVersion })
          } else items.push(next)
        }
        t.version++
        t.updatedAt = new Date(ctx.now()).toISOString()
        await tx.put(t.taskId, { ...row, trip: r.trip })
        if (t.copyId) {
          const copy = await tx.get<import('../copies/materialize').Copy>(t.copyId)
          if (copy?.familyId === h.familyId && copy.state === 'ready' && copy.sourceId) {
            copy.trip = r.trip
            copy.version++
            await tx.put(t.copyId, copy)
          }
        }
        return { id: t.taskId, value: undefined, changed: true }
      }),
    'preparation.defaults': (x) =>
      ctx.db.run(async (tx) => {
        const h = await ctx.access(tx, x.familyId)
        return { revision: h.agentRevision, trip: h.trip }
      }),
    'preparation.saveDefaults': (x) =>
      change(ctx, 'preparation.saveDefaults', x, async (_, h) => {
        if (!x.trip) delete h.trip
        else h.trip = { area: x.trip.area, minutes: x.trip.minutes }
      }),
    'preparation.travel': async (x) => {
      ensure(
        process.env.ORANGE_PREPARATION !== 'off' && process.env.ORANGE_TRAVEL !== 'off',
        'MANUAL_AVAILABLE'
      )
      const { familyId } = x
      const start = await ctx.db.run(async (tx) => {
        const h = await ctx.access(tx, familyId)
        const t = 'taskId' in x ? (await find(tx, h, x.taskId)).task : undefined
        const notice =
          'notice' in x ? x.notice : 'copyId' in x ? (await ready(tx, h, x.copyId)).notice! : taskNotice(t!)
        const caregiverId = x.caregiverId ?? t?.responsibleCaregiverId ?? t?.plannedCaregiverId
        if (caregiverId) ensure(h.roster.caregivers.some((c) => c.caregiverId === caregiverId))
        return {
          notice,
          version: t?.version,
          revision: h.agentRevision,
          view: h.viewRevision,
          generation: member(h, ctx.actorId).membershipGeneration,
          child: checkChild(h, x.childId ?? t?.childId),
          caregiverId,
          id: t?.taskId
        }
      })
      const result = await planTravel(
        ctx,
        familyId,
        start.notice,
        x.trip,
        start.revision,
        start.child,
        start.caregiverId,
        start.id
      )
      return ctx.db.run(async (tx) => {
        const h = await ctx.access(tx, familyId)
        ensure(member(h, ctx.actorId).membershipGeneration === start.generation)
        requireVersion(h.agentRevision, start.revision)
        requireVersion(h.viewRevision, start.view)
        if ('taskId' in x || 'copyId' in x) {
          const ref = randomId(),
            id = key('tripReview', ref)
          await tx.insert(id, {
            id,
            kind: 'tripReview',
            state: 'pending',
            actor: ctx.actorId,
            generation: start.generation,
            familyId,
            due: ctx.now() + 600000,
            revision: h.agentRevision,
            taskId: start.id,
            version: start.version,
            copyId: 'copyId' in x ? x.copyId : undefined,
            trip: result.trip,
            decisions: result.decisions
          })
          result.reviewRef = ref
        }
        return result
      })
    }
  }
}
