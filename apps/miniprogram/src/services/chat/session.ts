import { CommandError, type Session, type Turn } from '@orange/contracts'
import { newId } from '../write'

type Identity = Pick<Session, 'actorId' | 'familyId' | 'membershipGeneration'>
export function sameScope(a: Identity, b?: Identity) {
  return (
    a.actorId === b?.actorId && a.familyId === b.familyId && a.membershipGeneration === b.membershipGeneration
  )
}
let epoch = 0
export class Conversation {
  readonly conversationId = newId()
  readonly scope: Identity & { sessionEpoch: number }
  readonly turns: Turn[] = []
  readonly cardIds = new Set<string>()
  private deleted = new Set<string>()
  private closed = false
  turnSeq = 0
  focusCardId?: string
  pendingChoice?: string[]
  scrollAnchor?: string
  constructor(
    { actorId, familyId, membershipGeneration }: Session,
    private active: () => Session | undefined
  ) {
    this.scope = Object.freeze({ actorId, familyId, membershipGeneration, sessionEpoch: ++epoch })
  }
  current = () => !this.closed && sameScope(this.scope, this.active())
  begin(text: string, base: Record<string, number>, quotedCardId?: string) {
    if (!this.current()) throw new CommandError('FORBIDDEN')
    const turn: Turn = {
      turnId: newId(),
      seq: ++this.turnSeq,
      state: 'queued',
      quotedCardId,
      baseEditRev: Object.freeze({ ...base }),
      parts: [
        { partId: newId(), operationId: newId(), order: 0, kind: 'text', attempt: 1, status: 'queued', text }
      ]
    }
    this.turns.push(turn)
    return turn
  }
  accepts(t: Turn) {
    return (
      this.current() &&
      this.turns.includes(t) &&
      t.state !== 'discarded' &&
      !(t.quotedCardId && this.deleted.has(t.quotedCardId))
    )
  }
  remove(id: string) {
    if (this.scrollAnchor === 'card-' + id) this.scrollAnchor = undefined
    this.deleted.add(id)
    this.cardIds.delete(id)
    if (this.focusCardId === id) this.focusCardId = undefined
    this.pendingChoice = undefined
  }
  close() {
    this.closed = true
    this.turns.length = 0
    this.cardIds.clear()
    this.deleted.clear()
    this.focusCardId = this.pendingChoice = this.scrollAnchor = undefined
  }
}
