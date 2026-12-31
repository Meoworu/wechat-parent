import { CommandError, type Bus, type Session } from '@orange/contracts'
import { sameScope } from './session'
import type { Recent } from './history'
import { createCard, type ChatCard } from './card'

export async function restore(
  bus: Bus,
  session: Session,
  r: Recent,
  current: () => boolean
): Promise<ChatCard> {
  const { familyId, membershipGeneration } = session
  const valid = () => {
    if (!current() || !sameScope(session, r.scope)) throw new CommandError('FORBIDDEN')
  }
  valid()
  if (!sameScope(session, await bus.call('session.open', {}))) throw new CommandError('FORBIDDEN')
  valid()
  const { sourceId, copyId, taskId } = r.bindings
  if (!r.draftRef && !sourceId && !copyId && !taskId && r.draft && !r.steps.length) return r.draft
  const locator = r.draftRef
    ? { draftRef: r.draftRef }
    : sourceId
      ? { sourceId }
      : copyId
        ? { copyId }
        : taskId
          ? { taskId }
          : undefined
  if (!locator) throw new CommandError('CHECK_STATUS')
  const state = await bus.call('card.resolve', { familyId, ...locator })
  valid()
  if (
    (sourceId && sourceId !== state.sourceId) ||
    (copyId && copyId !== state.copyId) ||
    (taskId && state.taskId && taskId !== state.taskId)
  )
    throw new CommandError('STALE_VERSION')
  if (state.state === 'new' && r.draft && r.draftRef) return { ...r.draft, draftRef: r.draftRef }
  if (!r.draftRef) throw new CommandError('LINK_UNAVAILABLE')
  const result = await bus.call('source.resolveDraft', {
    familyId,
    membershipGeneration,
    draftRef: r.draftRef
  })
  valid()
  if (
    result.state !== 'saved' ||
    result.review.sourceId !== state.sourceId ||
    result.review.revision !== state.revision ||
    state.copyId !== result.claim?.copyId
  )
    throw new CommandError('STALE_VERSION')
  const review = result.review
  const card = createCard(r.conversationId)
  return {
    ...card,
    kind: r.kind,
    cardId: r.cardId,
    title: review.title,
    locked: true,
    draftRef: r.draftRef,
    pendingSave: state.state !== 'ready',
    plans: r.draft?.plans ?? {},
    preparation: review.preparation,
    rows: review.reviewedItems.map((row) => ({ ...row, origin: 'message', manualFields: [], fieldRev: {} })),
    bindings: {
      ...r.bindings,
      sourceId: state.sourceId,
      copyId: state.copyId,
      revision: state.revision,
      copyVersion: state.copyVersion
    }
  }
}
