import {
  CommandError,
  listInputs,
  parse,
  reviewFields,
  type Bus,
  type ClaimPlan,
  type ClaimResume,
  type Claim,
  type Review,
  type Session
} from '@orange/contracts'
import { newId } from './write'

type Intent = 'join' | 'preview'
type Outcome = 'ready' | 'creating' | 'preview' | 'changed'
function content(review: Pick<Review, 'title' | 'reviewedItems' | 'preparation'>) {
  // 编辑器和存储返回的字段顺序可能不同。按契约归一化后再比较。
  return JSON.stringify([
    review.title.trim(),
    parse(reviewFields.reviewedItems, review.reviewedItems),
    parse(reviewFields.preparation, review.preparation)
  ])
}

// 一张卡片的一个页面实例。未确认的行、操作号均不写本地缓存。
export class DraftSession<T extends { draftRef: string; review: Review; expiresAt: number }> {
  review: Review
  claim?: Claim
  private resume?: ClaimResume
  private checked = false
  get verified() {
    return this.checked
  }
  private saving?: { content: string; revision: number; id: string }
  private claimId = newId()
  private pending?: 'save' | 'claim' | 'conflict'
  private submitting?: Promise<Outcome>

  constructor(
    private bus: Bus,
    readonly session: Session,
    readonly card: T,
    readonly current: () => boolean,
    private now = Date.now
  ) {
    this.review = card.review
  }

  private check() {
    if (!this.current()) throw new CommandError('FORBIDDEN')
  }

  private async verify() {
    this.check()
    const active = await this.bus.call('session.open', {})
    this.check()
    const { actorId, familyId, membershipGeneration } = this.session
    if (
      active.actorId !== actorId ||
      active.familyId !== familyId ||
      active.membershipGeneration !== membershipGeneration
    )
      throw new CommandError('FORBIDDEN')
  }

  get expired() {
    return !this.review.sourceId && this.now() >= this.card.expiresAt
  }

  async resolve() {
    this.checked = false
    await this.verify()
    await this.lookup()
    this.checked = true
    return this.review
  }

  private async lookup() {
    this.check()
    const { familyId, membershipGeneration } = this.session
    const result = await this.bus.call('source.resolveDraft', {
      familyId,
      membershipGeneration,
      draftRef: this.card.draftRef
    })
    this.check()
    if (result.state === 'saved') {
      this.review = result.review
      this.claim = result.claim
      this.resume = result.resume
    } else if (this.review.sourceId || this.expired) throw new CommandError('LINK_UNAVAILABLE')
  }

  submit(review: Review, intent: Intent, plans?: ClaimPlan[]) {
    this.submitting ??= this.perform(review, intent, plans).finally(() => {
      this.submitting = undefined
    })
    return this.submitting
  }

  // 回应不明且查询也失败时，保留待核对步骤。下次先查，再决定是否续写。
  private async reconcile() {
    const before = this.review.revision
    await this.lookup()
    const step = this.pending
    this.pending = undefined
    const attempted = this.saving
    if (before !== this.review.revision) {
      this.saving = undefined
      this.claimId = newId()
    }
    if (step === 'conflict') return 'changed'
    if (this.review.revision !== before) {
      if (
        step !== 'save' ||
        this.review.revision !== before + 1 ||
        attempted?.content !== content(this.review)
      )
        return 'changed'
    } else if (step === 'save' || !this.claim) throw new CommandError('CHECK_STATUS')
    return undefined
  }

  private async perform(input: Review, intent: Intent, plans?: ClaimPlan[]): Promise<Outcome> {
    if (!this.verified) throw new CommandError('UNAVAILABLE')
    await this.verify()
    if (this.pending) {
      const result = await this.reconcile()
      if (result) return result
      if (this.claim) return this.claim.state
    } else if (this.review.sourceId) {
      const revision = this.review.revision
      await this.lookup()
      if (this.claim) {
        if (intent !== 'join' || this.claim.state === 'ready' || !this.resume) return this.claim.state
        // 仅用户主动刷新时续建。沿用云端冻结的版本、操作号和安排。
        return this.join(this.resume)
      }
      if (revision !== this.review.revision) return 'changed'
    }
    if (this.expired) {
      await this.lookup()
      return 'changed'
    }
    const { familyId, membershipGeneration } = this.session
    if (!this.review.sourceId || content(input) !== content(this.review)) {
      const { sourceId, revision } = this.review
      const data = parse(listInputs['source.save'], {
        familyId,
        revision,
        title: input.title,
        reviewedItems: input.reviewedItems,
        preparation: input.preparation,
        operationId: newId(),
        ...(sourceId ? { sourceId } : { draftRef: this.card.draftRef, membershipGeneration })
      })
      const signature = content(data)
      if (this.saving?.content === signature && this.saving.revision === revision)
        data.operationId = this.saving.id
      this.saving = { content: signature, revision, id: data.operationId }
      try {
        const saved = await this.bus.call('source.save', data)
        this.check()
        this.review = saved
        if (saved.revision !== revision + 1 || content(saved) !== signature) {
          this.saving = undefined
          return 'changed'
        }
      } catch (error) {
        const result = await this.recover(error, 'save')
        if (result) return result
      }
      this.saving = undefined
      this.claimId = newId()
    }
    if (intent === 'preview') return 'preview'
    return this.join({ expectedVersion: this.review.revision, operationId: this.claimId, plans })
  }

  private async join(request: ClaimResume): Promise<Outcome> {
    this.check()
    try {
      const claim = await this.bus.call('checklist.claim', {
        familyId: this.session.familyId,
        sourceId: this.review.sourceId,
        ...request
      })
      this.check()
      this.claim = claim
    } catch (error) {
      const result = await this.recover(error, 'claim')
      if (result) return result
    }
    if (!this.claim) throw new CommandError('CHECK_STATUS')
    return this.claim.state
  }

  private recover(error: unknown, step: 'save' | 'claim') {
    if (error instanceof CommandError && error.code === 'STALE_VERSION') this.pending = 'conflict'
    else if (
      !(error instanceof CommandError) ||
      error.code === 'CHECK_STATUS' ||
      error.code === 'UNAVAILABLE'
    )
      this.pending = step
    else throw error
    return this.reconcile()
  }
}
