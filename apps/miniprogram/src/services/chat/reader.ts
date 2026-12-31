import type { Message } from './turn'
export function anchor(m: Message, pinned: boolean) {
  if (!pinned) return
  return m.retry ? 'msg-' + m.id : m.card ? 'card-' + m.card : 'chat-end'
}
export function scrollTarget(end: boolean, height: number, viewport: number, top: number) {
  return Math.max(0, end ? Math.ceil(height - viewport) : top - 6)
}
export function awayFromLatest(contentBottom: number, viewportBottom: number) {
  return contentBottom - viewportBottom > 2
}
