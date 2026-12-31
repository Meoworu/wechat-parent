import {
  CommandError,
  requireVersion,
  suggestionCheck,
  type Handlers,
  type Travel,
  type Trip
} from '@orange/contracts'
import { travelSuggestions } from '../../../../../packages/family-agent/src/departure'
import { newId } from '../write'
import type { Store } from './store'
import type { Runtime } from './runtime'
import { gate } from './gate'
export function mockTravel(store: Store, rt: Runtime): Partial<Handlers> {
  const reviews = new Map<
    string,
    { actor: string; generation: number; due: number; taskId: string; data: Travel }
  >()
  const revision = (id: string) => store.data.revisions[id] ?? 5
  return {
    'preparation.defaults': (x) =>
      rt.run(() => {
        rt.session(x.familyId)
        return { revision: revision(x.familyId), trip: store.data.defaults?.[x.familyId] }
      }),
    'preparation.saveDefaults': (x) =>
      store.write(rt, 'preparation.saveDefaults', x, (db) => {
        if (rt.session(x.familyId).role !== 'owner') throw new CommandError('FORBIDDEN')
        requireVersion(revision(x.familyId), x.expectedVersion)
        const trips = (db.defaults ??= {})
        if (x.trip) trips[x.familyId] = { area: x.trip.area, minutes: x.trip.minutes }
        else delete trips[x.familyId]
      }),
    'preparation.travel': (x) =>
      rt.run(() => {
        const db = store.data,
          { familyId } = x
        const { membershipGeneration } = rt.session(familyId)
        if (!rt.agentAvailable) throw new CommandError('MANUAL_AVAILABLE')
        const t =
          'taskId' in x
            ? db.tasks.find((t) => t.familyId === familyId && t.taskId === x.taskId && !t.stopped)
            : 'copyId' in x
              ? db.tasks.find(
                  (t) => t.familyId === familyId && t.copyId === x.copyId && t.sourceFacts?.kind === 'meeting'
                )
              : undefined
        if (!t && !('notice' in x)) throw new CommandError('FORBIDDEN')
        const trip = x.trip
        const data: Travel = {
          trip,
          revision: revision(familyId),
          weather: 'skipped',
          evidence: [],
          conflicts: [],
          decisions: []
        }
        const meeting = 'notice' in x ? x.notice.items.find((r) => r.kind === 'meeting') : t?.sourceFacts
        if (!meeting?.date || !meeting.time || meeting.kind !== 'meeting') return data
        const { date, time } = meeting
        if (trip.area && meeting.place) data.weather = 'unavailable'
        data.trip = { ...trip, date }
        const child =
          x.childId ??
          t?.childId ??
          (db.rosters[familyId].children.length === 1 ? db.rosters[familyId].children[0].childId : undefined)
        Object.assign(data, travelSuggestions(trip, date, time, rt.now().getTime(), [], '', child))
        if (t) {
          const reviewRef = newId()
          reviews.set(reviewRef, {
            actor: rt.actor,
            generation: membershipGeneration,
            due: rt.now().getTime() + 600000,
            taskId: t.taskId,
            data
          })
          data.reviewRef = reviewRef
        }
        return data
      }),
    'preparation.confirmTrip': (x) =>
      store.write(rt, 'preparation.confirmTrip', x, (db) => {
        const t = db.tasks.find(
          (t) => t.taskId === x.taskId && t.familyId === x.familyId && !t.stopped && !t.done
        )
        const r = reviews.get(x.reviewRef)
        if (
          !r ||
          !t ||
          r.taskId !== t.taskId ||
          r.actor !== rt.actor ||
          rt.session(x.familyId).membershipGeneration !== r.generation
        )
          throw new CommandError('FORBIDDEN')
        const activity = gate(db, t, rt.actor)
        if (activity && activity.view.state !== 'current') throw new CommandError('REQUEST_CHANGED')
        requireVersion(revision(x.familyId), r.data.revision)
        requireVersion(t.version, x.expectedVersion)
        if (rt.now().getTime() >= r.due) throw new CommandError('STALE_VERSION')
        const items = (t.checklist ??= [])
        for (const d of r.data.decisions) {
          const next = suggestionCheck(d),
            old = items.find((i) => i.itemId === next.itemId)
          if (old) {
            if (!old.done && old.privateNote) Object.assign(old, next, { doneVersion: old.doneVersion })
          } else items.push(next)
        }
        ;(db.trips ??= {})[x.taskId] = r.data.trip
        const copy = db.copies.find((c) => c.copyId === t.copyId && c.familyId === t.familyId)
        if (copy) copy.version++
        t.version++
      })
  }
}
