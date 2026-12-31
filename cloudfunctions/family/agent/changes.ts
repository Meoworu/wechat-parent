import { stopHelp } from '../handoff/invalidate'
import {
  localLines,
  linesOf,
  type Source,
  patchLines,
  requireVersion,
  type Handlers,
  type Line,
  type Task
} from '@orange/contracts'
import {
  receiptKey,
  ensure,
  member,
  key,
  randomId,
  type Context,
  type Tx,
  type Home
} from '../core/cloudbase'
import { find, taskIdFor, type Row } from '../tasks/commands'
import { pubKey, type Publication } from '../sources/publication'
import { cardKey, reference, type Card } from '../sources/commands'
import type { Copy } from '../copies/materialize'
import { plan, applyPlan, type ChangeRecord } from '../copies/map'
import { invalidate } from '../reminders/commands'

export async function load(tx: Tx, h: Home, id: string) {
  const copy = await tx.get<Copy>(id)
  ensure(
    copy?.familyId === h.familyId &&
      copy.copyId === id &&
      copy.state === 'ready' &&
      !copy.applying &&
      !copy.cancelled
  )
  let lines = copy.lines
  if (!lines && copy.cursor === copy.itemCount && !copy.appliedRevision) {
    if (copy.snapshotId) {
      const p = await tx.get<Publication>(pubKey(copy.sourceId, copy.sourceRevision))
      if (p?.snapshotId === copy.snapshotId) {
        const ref = await reference(tx, p.authorId, 'class', p.snapshotId)
        const old = await tx.get<Card>(cardKey(ref))
        if (
          old?.state === 'active' &&
          old.snapshotId === copy.snapshotId &&
          old.sourceId === copy.sourceId &&
          old.sourceRevision === copy.sourceRevision &&
          old.publicItems.length === copy.itemCount
        )
          lines = old.lines
      }
    } else {
      const source = await tx.get<Source>(key('source', copy.sourceId))
      if (
        source?.revision === copy.sourceRevision &&
        source.homeFamilyId === h.familyId &&
        source.reviewedItems.length === copy.itemCount
      )
        lines = linesOf(source.title, source.reviewedItems)
    }
    if (lines) {
      const groups = new Map(lines.filter((l) => l.role === 'group').map((l) => [l.groupKey, l]))
      for (const l of lines) {
        const g = groups.get(l.groupKey)
        ensure(g, 'REVIEW_REQUIRED')
        const local = copy.snapshotId ? 'row-' + g.index : g.groupKey
        l.taskId = taskIdFor(h.familyId, local, id)
        const t = (await tx.get<Row>(l.taskId))?.task
        ensure(t?.copyId === id && t.familyId === h.familyId && t.localItemId === local, 'REVIEW_REQUIRED')
        if (l.role === 'check') {
          l.checkItemId = copy.snapshotId ? 'row-' + l.index : l.stableLineKey
          ensure(
            t.checklist?.some((i) => i.itemId === l.checkItemId && !i.privateNote),
            'REVIEW_REQUIRED'
          )
        }
      }
    }
  }
  ensure(lines?.length, 'REVIEW_REQUIRED')
  const rows = new Map<string, Row>()
  for (const line of lines) {
    if (!line.taskId || rows.has(line.taskId)) continue
    const row = await find(tx, h, line.taskId)
    ensure(row.task.copyId === id)
    ensure(!row.activityId, 'REVIEW_REQUIRED')
    rows.set(line.taskId, row)
  }
  return { copy, lines, rows, tasks: [...rows.values()].map((r) => r.task) }
}
type Ticket = ChangeRecord & {
  id: string
  state: 'pending'
  kind: 'changeReview'
  due: number
  cardKey?: string
}
export function changes(ctx: Context): Partial<Handlers> {
  const { db, actorId, access, now } = ctx
  return {
    'preparation.changeStatus': (x) =>
      db.run(async (tx) => {
        const h = await access(tx, x.familyId)
        const row = await tx.get<{
          command: string
          generation: number
          expiresAt: number
          resultId: string
        }>(receiptKey(actorId, { familyId: x.familyId, operationId: x.originalOperationId }))
        return {
          recorded:
            !!row &&
            row.command === 'preparation.confirmChange' &&
            row.generation === member(h, actorId).membershipGeneration &&
            row.expiresAt > now() &&
            row.resultId === x.copyId
        }
      }),
    'preparation.changePreview': (x) =>
      db.run(async (tx) => {
        const h = await access(tx, x.familyId)
        const { copy, lines: stored, tasks } = await load(tx, h, x.copyId)
        const lines = 'classRef' in x ? stored : localLines(stored, tasks)
        const baseline = copy.appliedRevision ?? copy.sourceRevision
        const ref = randomId(),
          id = key('changeReview', ref)
        const cardId = 'classRef' in x ? cardKey(x.classRef) : undefined
        const card = cardId ? await tx.get<Card>(cardId) : undefined
        let next: Line[]
        if ('cancel' in x) next = []
        else if ('patches' in x) next = patchLines(lines, x.patches, randomId)
        else {
          ensure(
            card?.state === 'active' && card.sourceId === copy.sourceId && card.lines && copy.snapshotId,
            'LINK_UNAVAILABLE'
          )
          ensure(card.sourceRevision > baseline, 'STALE_VERSION')
          next = card.lines
        }
        const data = plan(
          lines,
          next,
          tasks,
          copy.version,
          baseline,
          ref,
          now(),
          card?.sourceRevision,
          card?.snapshotId,
          copy.trip ?? copy.preparation?.trip,
          copy.preparation?.decisions,
          'cancel' in x
        )
        const ticket: Ticket = {
          ...data,
          preview: { ...data.preview, reviewRef: '' },
          id,
          state: 'pending',
          kind: 'changeReview',
          due: data.preview.due,
          cardKey: cardId,
          actorId,
          familyId: h.familyId,
          generation: member(h, actorId).membershipGeneration,
          copyId: x.copyId
        }
        await tx.insert(id, ticket)
        return data.preview
      }),
    'preparation.confirmChange': (x) =>
      ctx.write('preparation.confirmChange', x, async (tx, h, prior) => {
        const id = key('changeReview', x.reviewRef)
        const ticket = await tx.get<Ticket>(id)
        if (prior) {
          const copy = await tx.get<Copy>(x.copyId)
          ensure(copy?.familyId === h.familyId && copy.copyId === x.copyId)
          return {
            id: x.copyId,
            value: {
              copyId: x.copyId,
              appliedRevision: copy.appliedRevision ?? copy.sourceRevision,
              changed: 0,
              viewRevision: h.viewRevision
            }
          }
        }
        ensure(
          ticket?.actorId === actorId &&
            ticket.familyId === x.familyId &&
            ticket.generation === member(h, actorId).membershipGeneration &&
            ticket.copyId === x.copyId
        )
        const { copy, lines, rows, tasks } = await load(tx, h, x.copyId)
        const result = (changed: number, bump = false) => ({
          id: x.copyId,
          changed: bump,
          value: {
            copyId: x.copyId,
            appliedRevision: copy.appliedRevision ?? copy.sourceRevision,
            changed,
            viewRevision: h.viewRevision + Number(bump)
          }
        })
        if (
          prior ||
          ticket.done ||
          (ticket.targetSnapshotId &&
            (copy.appliedRevision ?? copy.sourceRevision) === ticket.preview.targetRevision)
        )
          return result(0)
        ensure(ticket.due > now(), 'STALE_VERSION')
        requireVersion(copy.version, x.expectedVersion)
        requireVersion(copy.version, ticket.preview.copyVersion)
        if (ticket.cardKey) {
          const card = await tx.get<Card>(ticket.cardKey)
          ensure(
            card?.state === 'active' &&
              card.snapshotId === ticket.targetSnapshotId &&
              card.sourceId === copy.sourceId &&
              card.sourceRevision > (copy.appliedRevision ?? copy.sourceRevision),
            'STALE_VERSION'
          )
        }
        const { next, modified } = applyPlan(ticket, lines, tasks, x.decisions, now(), (l) => {
          const localItemId = 'change_' + randomId()
          return {
            taskId: taskIdFor(x.familyId, localItemId, x.copyId),
            copyId: x.copyId,
            familyId: x.familyId,
            localItemId,
            sourceItemId: localItemId,
            title: l.publicFact.title,
            version: 0,
            done: false,
            doneVersion: 0,
            order: h.order++,
            updatedAt: new Date(now()).toISOString()
          }
        })
        for (const t of tasks) {
          if (!modified.has(t.taskId)) continue
          await stopHelp(tx, h, t, now(), true)
          await invalidate(tx, t.taskId, now())
          const row = rows.get(t.taskId)
          if (row) await tx.put(t.taskId, { ...row, task: t })
          else
            await tx.insert(t.taskId, { kind: 'task', familyId: h.familyId, source: copy.sourceId, task: t })
        }
        if (ticket.preview.cancel) {
          copy.cancelled = true
          if (copy.preparation) copy.preparation.state = 'cancelled'
          h.offers = h.offers?.filter((id) => id !== copy.copyId)
        } else {
          const meeting = tasks.find((t) => !t.stopped && t.sourceFacts?.kind === 'meeting')?.sourceFacts
          const trip = copy.trip ?? copy.preparation?.trip
          if (trip && meeting) {
            copy.trip = { ...trip, date: meeting.date }
            if (
              ticket.preview.changes.some(
                (d) =>
                  d.before?.kind === 'meeting' &&
                  d.before.place !== d.after?.place &&
                  x.decisions.some((r) => r.key === d.key && r.choice === 'apply')
              )
            )
              delete copy.trip.area
          }
          if (copy.notice) copy.notice.items = next.map((l) => l.publicFact)
        }
        copy.lines = copy.snapshotId && !ticket.targetSnapshotId && !ticket.preview.cancel ? lines : next
        copy.version++
        copy.appliedRevision = ticket.preview.targetRevision
        if (ticket.targetSnapshotId) copy.appliedSnapshotId = ticket.targetSnapshotId
        await tx.put(copy.copyId, copy)
        await tx.put(id, { ...ticket, done: true })
        return result(modified.size, true)
      })
  }
}
