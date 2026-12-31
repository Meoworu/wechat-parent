import { useState, useEffect, useRef } from 'react'
import Taro, { useDidShow, useDidHide } from '@tarojs/taro'
import { View } from '@tarojs/components'
import type { Session } from '@orange/contracts'
import { bus } from '../services'
import type { ChatCard } from '../services/chat/card'
import { query, type Answer } from '../services/chat/query'
import { suggest } from '../services/chat/management'
import type { Chat } from '../services/chat/turn'
export function CardStatus({
  card,
  session,
  chat,
  ended
}: {
  card: ChatCard
  session: Session
  chat: Chat
  ended: (v: boolean) => void
}) {
  const [answer, set] = useState<Answer>()
  const seq = useRef(0),
    hidden = useRef(false)
  const { bindings, kind } = card
  const topic = kind === 'activity' ? 'attendance' : kind === 'help' ? 'help' : 'claims'
  async function refresh() {
    const n = ++seq.current
    const current = () =>
      chat.session.current() && !hidden.current && n === seq.current && chat.cards.has(card.cardId)
    const result = await query(bus, session, topic, '', bindings, current)
    if (!current()) return
    set(result)
    ended(!!result.ended || result.text.includes('暂时查不到'))
    const live = chat.cards.get(card.cardId)
    if (
      live &&
      ((result.activityId && result.activityId !== bindings.activityId) ||
        (result.requestId && result.requestId !== bindings.requestId))
    ) {
      chat.update({
        ...live,
        bindings: { ...live.bindings, activityId: result.activityId, requestId: result.requestId }
      })
    }
  }
  useEffect(() => {
    void refresh()
    return () => {
      seq.current++
    }
  }, [kind, bindings.taskId, bindings.sourceId, bindings.revision, bindings.activityId, bindings.requestId])
  useDidHide(() => {
    hidden.current = true
    seq.current++
    set(undefined)
  })
  useDidShow(() => {
    if (hidden.current) {
      hidden.current = false
      void refresh()
    }
  })
  async function change() {
    if (!answer?.activityId || !card.proposal) return
    try {
      const state = await bus.call('activity.status', { activityId: answer.activityId })
      if (!chat.session.current() || !state.host || state.status !== 'open' || !state.ref) {
        void refresh()
        return
      }
      const k = suggest(session, state, card.proposal.changes)
      await Taro.navigateTo({ url: '/pages/activity/change?ref=' + state.ref + '&proposal=' + k })
    } catch {
      void refresh()
    }
  }
  return (
    <View className="card-status">
      <View className="hint">{answer?.text ?? '正在核对…'}</View>
      <View className="line-actions">
        {answer?.url && (
          <View
            className="link card-detail"
            aria-role="button"
            onClick={() => Taro.navigateTo({ url: answer.url! })}
          >
            {answer.label}
          </View>
        )}
        {answer?.activityId && !answer.ended && card.proposal && (
          <View className="link card-reschedule" aria-role="button" onClick={change}>
            核对活动变更
          </View>
        )}
        <View className="link card-refresh" aria-role="button" onClick={refresh}>
          重新查看
        </View>
      </View>
    </View>
  )
}
