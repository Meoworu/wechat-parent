import {
  chatInput,
  questionOf,
  type CardKind,
  type Proposal,
  CommandError,
  safeParse,
  type Turn,
  type RecognitionStatus,
  type ChatReply
} from '@orange/contracts'
import { query, type Answer, type Topic } from './query'
import { newId } from '../write'
import { request, type Recognition } from './adapter'
import { Conversation } from './session'
import { candidates, merge, overlap, retype, uniqueFacts } from './merge'
import { createCard, type ChatCard } from './card'

export type Message = {
  id: string
  text: string
  reply: string
  cards?: string[]
  choices?: { ids: string[]; patch?: Extract<Proposal, { op: 'amend' }> }[]
  card?: string
  link?: string
  turn?: Turn
  answer?: Answer
  topic?: Topic
  retry?: boolean
  segments?: string[]
  order?: Record<string, number>
}
export class Chat {
  childNames?: Record<string, string>
  readonly messages: Message[] = []
  readonly cards = new Map<string, ChatCard>()
  private applied = new Set<string>()
  private dates = new Map<string, string>()
  private lastPatch = new Map<string, { seq: number; rev: number }>()
  private tail = Promise.resolve()
  constructor(
    readonly session: Conversation,
    private adapter: Recognition,
    private today: () => string,
    private render: () => void,
    private bus?: import('@orange/contracts').Bus
  ) {}
  close() {
    this.session.close()
    this.messages.length = 0
    this.cards.clear()
    this.dates.clear()
    this.lastPatch.clear()
    this.applied.clear()
  }
  resume(c: ChatCard) {
    if (!this.session.current() || this.cards.has(c.cardId)) return
    const m = { id: newId(), text: '', reply: c.locked ? '请核对最新日程。' : '接着整理吧。' }
    this.messages.push(m)
    this.add(m, c)
    this.render()
  }
  update(c: ChatCard) {
    if (!this.session.current() || !this.session.cardIds.has(c.cardId)) return
    this.cards.set(c.cardId, c)
    this.render()
  }
  private add(m: Message, c: ChatCard) {
    this.session.cardIds.add(c.cardId)
    this.session.focusCardId = c.cardId
    m.card ??= c.cardId
    ;(m.cards ??= []).push(c.cardId)
    this.cards.set(c.cardId, c)
  }
  importPublic(p: Extract<Proposal, { op: 'create' }>) {
    const m = { id: newId(), text: '', reply: '只带来了公共事项，请重新核对我家安排。' }
    this.messages.push(m)
    this.add(m, createCard(this.session.conversationId, p))
    this.render()
  }
  changeKind(id: string, kind: CardKind) {
    const c = this.cards.get(id)
    if (!c || !this.session.current()) return
    const next = retype(c, kind)
    if (next.cardId === id) return this.update(next)
    const m = { id: newId(), text: '', reply: '另存为草稿，原日程不变。' }
    this.messages.push(m)
    this.add(m, next)
    this.render()
  }
  manual() {
    const m: Message = { id: newId(), text: '', reply: '直接填在这里吧' }
    this.messages.push(m)
    this.add(m, createCard(this.session.conversationId))
    this.render()
  }
  remove(id: string, history = false) {
    this.cards.delete(id)
    this.session.remove(id)
    for (const m of this.messages) {
      if (m.turn?.quotedCardId === id && m.turn.state !== 'applied') {
        m.turn.state = m.turn.parts[0].status = 'discarded'
        m.retry = false
        m.reply = '原草稿已删除'
      }
      if (m.cards?.includes(id)) {
        m.cards = m.cards.filter((k) => k !== id)
        m.card = m.cards[0]
        m.reply = m.card ? '已保留其他安排' : history ? '本机记录已删除' : '草稿已删除'
      }
      if (m.link === id) {
        delete m.link
        m.reply = '草稿已删除'
      }
      if (m.choices?.some((choice) => choice.ids.includes(id))) {
        delete m.choices
        m.reply = '可选的卡片有变化，请重新说明。'
        if (m.turn) m.turn.state = m.turn.parts[0].status = 'discarded'
      }
    }
    this.render()
  }
  repeated(text: string, quotedCardId?: string) {
    return this.messages.find(
      (m) =>
        m.text === text &&
        m.turn?.parts[0].kind === 'text' &&
        m.turn.quotedCardId === quotedCardId &&
        m.turn.state !== 'discarded' &&
        (m.turn.state === 'processing' || !!m.cards?.length)
    )
  }
  send(text: string, image?: string, quotedCardId?: string) {
    if ((!image && !/[\u3400-\u9fffA-Za-z0-9]/.test(text)) || text.length > 6000)
      throw new CommandError('INVALID_INPUT')
    if (quotedCardId && !this.cards.has(quotedCardId)) throw new CommandError('REVIEW_REQUIRED')
    const repeated = !image && !questionOf(text) && this.repeated(text, quotedCardId)
    if (repeated) return Promise.resolve(repeated)
    const turn = this.session.begin(
      text,
      Object.fromEntries([...this.cards].map(([id, c]) => [id, c.editRev])),
      quotedCardId
    )
    if (image) turn.parts[0].kind = 'image'
    this.dates.set(turn.turnId, this.today())
    const m: Message = { id: turn.turnId, text, reply: '正在整理…', turn }
    this.messages.push(m)
    return this.enqueue(m, turn, image)
  }
  sendParts(images: string[], segments: string[], quote?: string) {
    segments = segments.map((x) => x.trim()).filter(Boolean)
    const text = segments.join('\n')
    if (!images.length && questionOf(text)) return this.send(text, undefined, quote)
    if (images.length > 3 || (!images.length && !text) || text.length > 6000 || segments.length > 32)
      throw new CommandError('INVALID_INPUT')
    if (quote && !this.cards.has(quote)) throw new CommandError('REVIEW_REQUIRED')
    const t = this.session.begin(
      text,
      Object.fromEntries([...this.cards].map(([id, c]) => [id, c.editRev])),
      quote
    )
    const part = t.parts[0]
    t.parts = images.map((_, order) => ({
      ...part,
      order,
      kind: 'image',
      text: '',
      partId: newId(),
      operationId: newId()
    }))
    if (text) t.parts.push({ ...part, order: images.length })
    this.dates.set(t.turnId, this.today())
    const m: Message = { id: t.turnId, text, reply: '正在整理…', turn: t, segments, order: {} }
    this.messages.push(m)
    return this.processParts(m, t, images)
  }
  retryParts(m: Message, images: string[]) {
    if (!m.retry || !m.turn || !this.session.accepts(m.turn)) return
    return this.processParts(m, m.turn, images)
  }
  private processParts(m: Message, t: Turn, images: string[]) {
    const current = () => this.session.accepts(t)
    m.retry = false
    t.state = 'processing'
    m.reply = '正在整理…'
    this.render()
    this.tail = this.tail.then(async () => {
      for (const part of t.parts) {
        if (!current()) return
        if (part.status === 'applied' || part.status === 'discarded') continue
        if (part.status !== 'queued') {
          part.operationId = newId()
          part.attempt++
        }
        part.status = 'processing'
        const { operationId, partId, kind, attempt } = part
        const ref = {
          operationId,
          partId,
          attempt,
          date: this.dates.get(t.turnId)!,
          timezone: 'Asia/Shanghai' as const
        }
        try {
          const data = await request(
            this.adapter,
            kind === 'image'
              ? { ...ref, kind, imageBase64: images[part.order] }
              : { ...ref, kind, segments: m.segments!.map((text) => ({ segmentId: newId(), text })) },
            58000,
            current
          )
          if (!current()) return
          this.apply(m, t, data)
          for (const id of m.cards ?? []) m.order![id] ??= part.order
          part.status = 'applied'
        } catch (e) {
          if (!current()) return
          const state =
            e instanceof CommandError && e.code === 'CHECK_STATUS'
              ? await this.adapter.status({ operationId, partId, kind }).catch(() => 'unknown')
              : 'failed'
          if (!current()) return
          part.status = state === 'failed' ? 'failed' : 'unknown'
        }
      }
      if (!current()) return
      m.cards?.sort((a, b) => m.order![a] - m.order![b])
      m.card = m.cards?.[0]
      const failed = t.parts.filter((p) => p.status === 'failed' || p.status === 'unknown')
      m.retry = !!failed.length
      t.state = failed.length ? 'failed' : m.choices?.length ? 'needsChoice' : 'applied'
      if (failed.length)
        m.reply =
          failed.map((p) => (p.kind === 'image' ? '第 ' + (p.order + 1) + ' 张图片' : '文字')).join('、') +
          '没能取回结果，可只重试这部分。'
      this.render()
    })
    return this.tail.then(() => m)
  }
  retry(m: Message) {
    const t = m.turn
    if (!t || !m.retry || !this.session.accepts(t)) return
    const part = t.parts[0]
    part.attempt++
    part.operationId = newId()
    return this.enqueue(m, t)
  }
  private enqueue(m: Message, t: Turn, image?: string) {
    const part = t.parts[0],
      attempt = part.attempt
    m.retry = false
    m.reply = image ? '正在看截图里的通知…' : '正在理解这条消息…'
    part.status = t.state = 'processing'
    this.render()
    const current = () => this.session.accepts(t) && part.attempt === attempt
    const q = { operationId: part.operationId, partId: part.partId, kind: part.kind }
    const ref = { ...q, attempt, date: this.dates.get(t.turnId)!, timezone: 'Asia/Shanghai' as const }
    const x = safeParse(chatInput, { ...ref, segments: [{ segmentId: newId(), text: m.text }] })
    // 图片只存在于当前请求，不写入会话或重试缓存。
    const topic = !image && questionOf(m.text)
    const pending = topic
      ? Promise.resolve<ChatReply>({ ...q, proposals: [{ op: 'query', topic, evidence: [] }] })
      : image
        ? request(
            this.adapter,
            { ...ref, kind: 'image', imageBase64: image, caption: m.text || undefined },
            58000,
            current
          )
        : x.success
          ? request(this.adapter, x.output)
          : Promise.reject(new CommandError('INVALID_INPUT'))
    const result = pending.then(
      (data) => ({ data }),
      (error) => ({ error })
    )
    this.tail = this.tail.then(async () => {
      const value = await result
      if (!current()) return
      try {
        if ('error' in value) throw value.error
        const question = value.data.proposals.find((p) => p.op === 'query')
        if (question?.op === 'query' && this.bus) {
          m.topic = question.topic
          await this.refresh(m)
          if (!current()) return
        }
        this.apply(m, t, value.data)
        part.status = t.state = m.choices?.length ? 'needsChoice' : 'applied'
      } catch (e) {
        let state: RecognitionStatus = 'failed'
        if (e instanceof CommandError && e.code === 'CHECK_STATUS') {
          state = await this.adapter.status(q).catch(() => 'unknown' as const)
          if (!current()) return
        }
        const review = e instanceof CommandError && e.code === 'REVIEW_REQUIRED'
        part.status = t.state = review ? 'needsChoice' : state === 'failed' ? 'failed' : 'unknown'
        m.reply = review
          ? '没能确定改哪一项，请直接修改卡片。'
          : state === 'failed'
            ? '有内容没识别全，请分开发送或手填。'
            : '结果未取回，可手填或重新识别。'
        if (part.kind === 'image' && !review)
          m.reply =
            state === 'failed'
              ? '暂时没能识别图片，请重选截图、粘贴文字或手填。'
              : '截图结果未取回，请手填或重新选图发送。'
        m.retry = !review && part.kind === 'text'
      }
      if (current()) this.render()
    })
    return this.tail.then(() => m)
  }
  private patch(m: Message, t: Turn, c: ChatCard, p: Extract<Proposal, { op: 'amend' }>) {
    // 同队列前一轮已完成时，以它为基线。手改、迟到的选择和旧轮重试仍使用发送时版本。
    const prior = this.lastPatch.get(c.cardId)
    const base =
      prior && prior.seq < t.seq && prior.rev === c.editRev ? prior.rev : (t.baseEditRev[c.cardId] ?? 0)
    const updated = merge(c, p, base)
    if (!updated.proposal) this.lastPatch.set(updated.cardId, { seq: t.seq, rev: updated.editRev })
    if (updated.cardId !== c.cardId) this.add(m, updated)
    else this.cards.set(c.cardId, updated)
    m.link = updated.cardId
    this.session.focusCardId = updated.cardId
    return updated.changed ?? '已更新'
  }
  choose(m: Message, id: string) {
    const t = m.turn,
      c = this.cards.get(id),
      choice = m.choices?.[0]
    if (!c || !t || !this.session.accepts(t) || !choice?.ids.includes(id)) return
    try {
      m.reply = choice.patch ? this.patch(m, t, c, choice.patch) : '请在这张卡上核对修改。'
      m.link ??= id
    } catch {
      m.reply = '请直接修改这张卡。'
      m.link = id
    }
    m.choices!.shift()
    this.session.pendingChoice = m.choices?.[0]?.ids
    if (!m.choices!.length) t.parts[0].status = t.state = 'applied'
    else m.reply += ' 另一处要改哪张？'
    this.render()
  }
  private checks = new WeakMap<Message, number>()
  clearAnswers() {
    for (const m of this.messages)
      if (m.topic) {
        this.checks.set(m, (this.checks.get(m) ?? 0) + 1)
        m.answer = undefined
        m.reply = '请重新查看最新情况。'
      }
    this.render()
  }
  async refresh(m: Message) {
    const t = m.turn
    if (!this.bus || !t || !m.topic || !this.session.accepts(t)) return
    const n = (this.checks.get(m) ?? 0) + 1
    this.checks.set(m, n)
    const current = () =>
      this.checks.get(m) === n &&
      this.session.accepts(t) &&
      (!t.quotedCardId || this.cards.has(t.quotedCardId))
    m.answer = undefined
    m.reply = '正在核对…'
    this.render()
    const bindings = t.quotedCardId ? this.cards.get(t.quotedCardId)?.bindings : undefined
    const answer = await query(this.bus, this.session.scope, m.topic, m.text, bindings, current, this.today())
    if (!current()) return
    m.answer = answer
    m.reply = answer.text
    this.render()
  }
  private apply(m: Message, t: Turn, result: ChatReply) {
    if (this.applied.has(result.partId)) return
    const privatePhoto = t.parts[0].kind === 'image' && !!m.text.trim()
    // 只允许指向发送时存在的卡，以及排在本轮之前、刚刚完成的创建。
    const ids = new Set(Object.keys(t.baseEditRev))
    for (const prior of this.messages) {
      if (prior === m) break
      for (const id of prior.cards ?? []) ids.add(id)
    }
    const replies: string[] = []
    const removed = Object.keys(t.baseEditRev).some((id) => !this.cards.has(id))
    for (const p of result.proposals) {
      if (p.op === 'create') {
        const draft = uniqueFacts(p)
        const next = createCard(
          this.session.conversationId,
          privatePhoto ? { ...draft, kind: 'home' } : draft
        )
        const match = m.order && m.cards?.map((id) => this.cards.get(id)).find((c) => c && overlap(c, next))
        if (match) this.cards.set(match.cardId, overlap(match, next)!)
        else this.add(m, next)
        continue
      }
      if (p.op === 'query') {
        replies.push(m.answer?.text ?? '暂时查不到最新情况。')
        continue
      }
      if (p.op === 'clarify' && p.reason !== 'ambiguous') {
        replies.push('没看清具体安排，请补充一下。')
        continue
      }
      if (m.order && p.op === 'amend') for (const id of m.cards ?? []) ids.add(id)
      let options = [...this.cards.values()].filter((c) => ids.has(c.cardId))
      if (t.quotedCardId) options = options.filter((c) => c.cardId === t.quotedCardId)
      else if (removed) options = []
      else if (p.op === 'amend') {
        const selector = p.selector ?? m.text.match(/集合|截止|回执/)?.[0]
        options = candidates(options, { ...p, selector }, this.dates.get(t.turnId)!, this.childNames)
      }
      if (privatePhoto) options = options.filter((c) => c.rows.every((r) => r.scope === 'home'))
      if (options.length > 1) {
        const choice = { ids: options.map((c) => c.cardId), patch: p.op === 'amend' ? p : undefined }
        ;(m.choices ??= []).push(choice)
        this.session.pendingChoice = m.choices[0].ids
      } else if (options.length === 1 && p.op === 'amend') {
        try {
          replies.push(this.patch(m, t, options[0], p))
        } catch {
          m.link = options[0].cardId
          replies.push('请在原卡核对要改的内容。')
        }
      } else replies.push('没能确定要改的内容，请引用卡片再说一次。')
    }
    if (m.cards?.length)
      replies.unshift(
        m.cards.length > 1
          ? '整理成了 ' + m.cards.length + ' 张卡，可分别加入日程。'
          : '整理好了，看看有没有遗漏～'
      )
    if (m.choices?.length) replies.push('想改哪一张？')
    m.reply = replies.join(' ')
    this.applied.add(result.partId)
  }
}
