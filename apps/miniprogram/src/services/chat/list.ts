import { CommandError, type Bus, type Session } from '@orange/contracts'
import { DraftSession } from '../draft-session'
import { reviewOf, type ChatCard } from './card'
export async function prepareList(
  bus: Bus,
  session: Session,
  c: ChatCard,
  current: () => boolean,
  draftRef: string
) {
  if (c.kind !== 'list' || !current() || !c.rows.some((r) => r.scope === 'public'))
    throw new CommandError('REVIEW_REQUIRED')
  const review = reviewOf(c)
  const draft = new DraftSession(bus, session, { draftRef, review, expiresAt: Infinity }, current)
  const prior = await draft.resolve()
  if (
    c.bindings.sourceId &&
    (prior.sourceId !== c.bindings.sourceId || prior.revision !== c.bindings.revision)
  )
    throw new CommandError('STALE_VERSION')
  if (!prior.sourceId && (await draft.submit(review, 'preview')) !== 'preview')
    throw new CommandError('CHECK_STATUS')
  const { sourceId, revision } = draft.review
  if (!sourceId || !current()) throw new CommandError('CHECK_STATUS')
  return { ...c, locked: true, draftRef, bindings: { ...c.bindings, sourceId, revision } }
}
