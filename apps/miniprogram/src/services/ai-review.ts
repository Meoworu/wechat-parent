import { CommandError, type Bus, type Session } from '@orange/contracts'
import { parseAiCard, type AiReview } from './review'
import { DraftSession } from './draft-session'

export class AiReviewSession extends DraftSession<AiReview> {
  constructor(bus: Bus, session: Session, raw: unknown, current: () => boolean, now = Date.now) {
    const card = parseAiCard(raw, session.timezone, now())
    if (!card) throw new CommandError('LINK_UNAVAILABLE')
    super(bus, session, card, current, now)
  }
}
