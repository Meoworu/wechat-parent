import { cardProjection, type Handlers } from '@orange/contracts'
import { ensure, member, type Context } from '../core/cloudbase'
import { copyKey, type Copy } from '../copies/materialize'
import { find } from '../tasks/commands'
import { linked, owned } from './commands'

export function resolveCard({ db, access, actorId }: Context): Handlers['card.resolve'] {
  return (x) =>
    db.run(async (tx) => {
      const h = await access(tx, x.familyId)
      const source =
        'sourceId' in x
          ? await owned(tx, h, actorId, x.sourceId)
          : 'draftRef' in x
            ? await linked(tx, h, actorId, x.draftRef)
            : undefined
      const task = 'taskId' in x ? (await find(tx, h, x.taskId)).task : undefined
      const id = source ? copyKey(h.familyId, source.sourceId) : 'copyId' in x ? x.copyId : task?.copyId
      const copy = id ? await tx.get<Copy>(id) : undefined
      if (id && !source) ensure(copy)
      if (copy) {
        ensure(
          copy.familyId === h.familyId && copy.copyId === id && copyKey(h.familyId, copy.sourceId) === id
        )
        if (source) ensure(source.sourceId === copy.sourceId)
        if (task) ensure(copy.state === 'ready')
      }
      const resume =
        !!copy?.operationId &&
        copy.author === actorId &&
        copy.generation === member(h, actorId).membershipGeneration &&
        !copy.snapshotId
      return cardProjection(source, copy, resume, task)
    })
}
