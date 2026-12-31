import { useState } from 'react'
import { View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import type { Session } from '@orange/contracts'
import { SelectionSheet } from '../../components/SelectionSheet'
import { bus } from '../../services'
import { recent, syncHistory } from '../../services/chat/local'
import type { Recent } from '../../services/chat/history'
import { restore } from '../../services/chat/restore'
import { sameScope } from '../../services/chat/session'
import type { Chat } from '../../services/chat/turn'
import { kindNames } from '../../services/chat/merge'

export function RecentMenu({
  chat,
  session,
  reset,
  jump,
  warn,
  reload
}: {
  chat: Chat
  session: Session
  reset: () => void
  jump: (id: string) => void
  warn: (s: string) => void
  reload: () => void
}) {
  const [rows, list] = useState<Recent[]>([])
  const [open, show] = useState(false)
  const [busy, wait] = useState(false)
  const [confirm, ask] = useState('')
  async function read() {
    if (busy) return
    wait(true)
    void Taro.hideKeyboard().catch(() => {})
    try {
      const active = await bus.call('session.open', {})
      if (!chat.session.current()) return
      if (!sameScope(session, active)) {
        chat.close()
        reload()
        return
      }
      if (!(await syncHistory(active))) throw Error()
      if (!chat.session.current()) return
      const available = recent.list(session)
      const checked = await Promise.all(
        available.map(async (r) => {
          if (!r.draftRef && !r.bindings.sourceId && !r.bindings.copyId && !r.bindings.taskId) return r
          try {
            const card = await restore(bus, session, r, chat.session.current)
            return { ...r, title: card.title, bindings: card.bindings }
          } catch {
            return undefined
          }
        })
      )
      if (!chat.session.current()) return
      list(checked.filter((r): r is Recent => !!r))
      show(true)
      ask('')
      warn('')
    } catch {
      warn('暂时无法核对记录，请联网重试。')
    } finally {
      wait(false)
    }
  }
  async function select(id: string) {
    show(false)
    const row = rows.find((r) => r.cardId === id)
    if (!row || !chat.session.current()) return
    if (confirm === id) {
      if (!recent.remove(session, id)) {
        warn('删除失败，请再试一次。')
        return
      }
      if (chat.cards.has(id)) chat.remove(id, true)
      ask('')
      list([])
      return
    }
    if (chat.cards.has(id)) {
      jump('card-' + id)
      return
    }
    const token = recent.token(id)
    wait(true)
    try {
      const current = () => chat.session.current() && recent.token(id) === token
      const card = await restore(bus, session, row, current)
      if (current() && recent.list(session).some((r) => r.cardId === id)) chat.resume(card)
    } catch {
      warn('暂时打不开，请联网后再试。')
    } finally {
      wait(false)
    }
  }
  return (
    <View className="recent-menu">
      <View className="link chat-new" aria-role="button" onClick={reset}>
        新对话
      </View>
      <View
        className="link chat-business"
        aria-role="button"
        onClick={() => Taro.reLaunch({ url: '/pages/home/index' })}
      >
        我家日程
      </View>
      <View
        className="link chat-published"
        aria-role="button"
        onClick={() => Taro.navigateTo({ url: '/pages/publications/index' })}
      >
        我发布的
      </View>
      <View
        className="link chat-activities"
        aria-role="button"
        onClick={() => Taro.navigateTo({ url: '/pages/activity/mine' })}
      >
        我的活动
      </View>
      <SelectionSheet<string>
        title="最近整理 · 30 天"
        visible={open}
        onDismiss={() => show(false)}
        triggerClassName="recent-trigger"
        trigger={
          <View className="link chat-recent" aria-role="button" onClick={read}>
            {busy ? '核对中…' : '最近整理'}
          </View>
        }
        onSelect={select}
      >
        {(choose) => (
          <View>
            {!rows.length && <View className="hint">这里会保留本机最近整理的卡片。</View>}
            {rows.map((r) => (
              <View key={r.cardId} className="recent-row">
                {confirm === r.cardId ? (
                  <View>
                    <View>仅删除本机记录。已保存的日程、分工和分享仍会保留。</View>
                    <View className="line-actions">
                      <View className="link" onClick={() => ask('')}>
                        保留
                      </View>
                      <View
                        className="link danger recent-confirm"
                        aria-role="button"
                        onClick={() => choose(r.cardId)}
                      >
                        确认删除
                      </View>
                    </View>
                  </View>
                ) : (
                  <>
                    <View className="recent-open" aria-role="button" onClick={() => choose(r.cardId)}>
                      <View>{r.title || '未命名'}</View>
                      <View className="hint">
                        {r.date} · {kindNames[r.kind]} · {r.draft ? '继续编辑' : '查看日程'}
                      </View>
                    </View>
                    <View
                      className="link danger recent-delete"
                      aria-role="button"
                      aria-label={'删除记录' + r.title}
                      onClick={() => ask(r.cardId)}
                    >
                      删除
                    </View>
                  </>
                )}
              </View>
            ))}
          </View>
        )}
      </SelectionSheet>
    </View>
  )
}
