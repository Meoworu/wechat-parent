import { CommandError, type Bus, type Session, type ClaimPlan, type Review } from '@orange/contracts'
import { DraftSession } from '../draft-session'
import { newId } from '../write'
import { reviewOf, type ChatCard } from './card'
import { plansOf } from './group'
import { ActionLog, failedStatus, type Status } from './actions'

export class ChatSave {
  private step?: DraftSession<{ draftRef: string; review: Review; expiresAt: number }>
  private frozen?: { review: Review; plans: ClaimPlan[]; cardId: string }
  private pending?: Promise<void>
  private log = new ActionLog()
  private copyVersion?: number
  status: Status = 'idle'
  get steps() {
    return this.log.steps
  }
  get ready() {
    return this.status === 'succeeded'
  }
  get bindings() {
    return {
      sourceId: this.step?.review.sourceId || undefined,
      revision: this.step?.review.revision,
      copyId: this.step?.claim?.copyId,
      copyVersion: this.copyVersion
    }
  }
  constructor(
    private bus: Bus,
    private target: Session,
    private current: () => boolean,
    readonly draftRef = 'chat_' + newId() + '_' + newId()
  ) {
    this.target = Object.freeze({ ...target })
  }

  matches(c: ChatCard) {
    return (
      !this.frozen ||
      JSON.stringify(this.frozen) ===
        JSON.stringify({ review: reviewOf(c), plans: plansOf(c), cardId: c.cardId })
    )
  }
  submit(c: ChatCard) {
    if (!this.current()) return Promise.reject(new CommandError('FORBIDDEN'))
    if (c.originalCardId) return Promise.reject(new CommandError('REVIEW_REQUIRED'))
    if (!this.matches(c)) return Promise.reject(new CommandError('IDEMPOTENCY_CONFLICT'))
    this.frozen ??= JSON.parse(JSON.stringify({ review: reviewOf(c), plans: plansOf(c), cardId: c.cardId }))
    this.pending ??= this.perform(this.frozen!)
      .catch((error) => {
        const code = (error as CommandError)?.code
        this.status = failedStatus(code)
        if (this.status === 'failed' && (this.step?.claim || this.steps.some((s) => s.status === 'unknown')))
          this.status = 'unknown'
        throw error
      })
      .finally(() => {
        this.pending = undefined
      })
    return this.pending
  }

  private async check() {
    const state = await this.bus.call('card.resolve', {
      familyId: this.target.familyId,
      draftRef: this.draftRef
    })
    if (!this.current()) throw new CommandError('FORBIDDEN')
    if (
      this.bindings.sourceId &&
      (this.bindings.sourceId !== state.sourceId || this.bindings.revision !== state.revision)
    )
      throw new CommandError('STALE_VERSION')
    if (this.bindings.copyId && this.bindings.copyId !== state.copyId) throw new CommandError('STALE_VERSION')
    for (const step of this.steps) {
      const ref = step.step === 'source.save' ? state.sourceId : state.copyId
      if (ref) {
        step.resultRef = ref
        step.status = step.step === 'checklist.claim' && state.state === 'creating' ? 'creating' : 'succeeded'
        delete step.lastCode
      }
    }
    this.copyVersion = state.copyVersion
    return state
  }
  private async perform({ review, plans, cardId }: NonNullable<ChatSave['frozen']>) {
    const prior = this.status
    this.status = 'running'
    this.step ??= new DraftSession(
      this.log.track(this.bus, cardId, this.current),
      this.target,
      { draftRef: this.draftRef, review, expiresAt: Infinity },
      this.current
    )
    if (!this.step.verified) await this.step.resolve()
    const state = await this.check()
    if (prior === 'stale') throw new CommandError('STALE_VERSION')
    const permitted = { new: 'save', saved: 'claim', creating: 'resume', ready: 'view' } as const
    if (!state.actions.includes(permitted[state.state])) throw new CommandError('FORBIDDEN')
    if (state.state === 'creating' && !state.canResume) throw new CommandError('FORBIDDEN')
    if (state.state === 'ready') {
      await this.step.resolve()
      if (this.step.claim?.state !== 'ready' || state.copyId !== this.step.claim.copyId)
        throw new CommandError('CHECK_STATUS')
      this.status = 'succeeded'
      return
    }
    if ((await this.step.submit(review, 'join', plans)) === 'changed') throw new CommandError('STALE_VERSION')
    const after = await this.check()
    if (after.state === 'ready' && this.step.claim?.state === 'ready') this.status = 'succeeded'
    else if (after.state === 'creating' && after.canResume) this.status = 'creating'
    else throw new CommandError('CHECK_STATUS')
  }
}
