import Taro from '@tarojs/taro'
import { aiNoticePayload, safeParse, type Hint,type Notice, type Review } from '@orange/contracts'
import { newId } from './write'

// 页面间只传一次性键。原文和截图不出录入页。
const drafts = new Map<string, Notice & {hints?:Hint[]}>()
export async function startReview(notice: Notice,hints?:Hint[]) {
  const key = newId()
  drafts.set(key, {...notice,hints})
  try { await Taro.navigateTo({ url: '/pages/review/index?draft=' + key }) }
  catch (error) { drafts.delete(key); throw error }
}
export function takeDraft(key: string) {
  const notice = drafts.get(key)
  drafts.delete(key)
  return notice
}

export function editableNotice(notice: Notice): Review {
  return { sourceId: '', revision: 0, title: notice.title,
    reviewedItems: notice.items.map(row => ({ ...row, itemId: newId(), scope: 'public' })) }
}

export function nativePageId() {
  try {
    const page = Taro.getCurrentInstance().page as { getPageId?(): number | string } | null
    return page?.getPageId?.()
  } catch { return undefined }
}

function localDay(time: number, timezone: string) {
  if (timezone === 'Asia/Shanghai') return new Date(time + 8 * 3600000).toISOString().slice(0, 10)
  try { return new Intl.DateTimeFormat('sv-SE', { timeZone: timezone }).format(time) }
  catch { return undefined }
}

export function parseAiCard(raw: unknown, timezone: string, now = Date.now()) {
  const result = safeParse(aiNoticePayload, raw)
  if (!result.success) return
  const { notice, dateHints, createdAt, draftRef } = result.output
  const created = Date.parse(createdAt)
  if (created > now) return
  const review = editableNotice(notice)
  const hints = new Map<string, string>()
  for (const { index, label } of dateHints ?? []) hints.set(review.reviewedItems[index].itemId, label)
  const day = localDay(created, timezone)
  return { review, draftRef, hints, expiresAt: created + 86400000, crossedDay: !day || day !== localDay(now, timezone) }
}
export function readAiReview(raw: unknown, timezone: string, now = Date.now()) {
  const card = parseAiCard(raw, timezone, now)
  if (card && now < card.expiresAt) return card
}
export type AiReview = NonNullable<ReturnType<typeof readAiReview>>
