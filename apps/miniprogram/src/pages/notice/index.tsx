import { useCallback, useContext, useEffect, useReducer, useRef, useState } from 'react'
import { Image, MovableArea, MovableView, ScrollView, View } from '@tarojs/components'
import Taro, { useRouter, useUnload, useDidShow, useDidHide } from '@tarojs/taro'
import { selectHome } from '../../services/write'
import { publicDraft } from '../../services/chat/merge'
import type { ChatCard as Draft } from '../../services/chat/card'
import { dayText } from '../../components/PublicItems'
import type { Session } from '@orange/contracts'
import { SessionContext } from '../../services/session'
import { bus, noticeExample, recognition, today } from '../../services'
import { Chat, type Message } from '../../services/chat/turn'
import { Conversation, sameScope } from '../../services/chat/session'
import { screenFont } from '../../styles/font'
import { PageHeader } from '../../components/PageHeader'
import { Avatar } from '../../components/Avatar'
import { ChatComposer } from '../../components/ChatComposer'
import { ChatCard } from '../../components/ChatCard'
import orange from '../../assets/orange.png'
import { RecentMenu } from './recent'
import { recent } from '../../services/chat/local'
import { anchor, scrollTarget, awayFromLatest } from '../../services/chat/reader'
import Legacy from './legacy'
import './index.scss'

const welcome = [
  '嗨，我是小橘，你家的日程助手～',
  '把群通知粘贴给我，点「＋」发截图，或直接说说家里的安排。我会按时间列好清单，标出地点和要带的东西。',
  '核对好再点「加入日程」，就能和家人分工、逐项打卡啦！',
  '有几件事可以一起说，想改哪张就点「引用」。'
]

function Welcome() {
  return (
    <View className="chat-reply" aria-label={'小橘说' + welcome.join(' ')}>
      <Avatar size="normal" />
      <View className="chat-welcome">
        {welcome.map((line) => (
          <View key={line}>{line}</View>
        ))}
      </View>
    </View>
  )
}

function Reply({ text }: { text: string }) {
  return (
    <View className="chat-reply" aria-label={'小橘说' + text}>
      <Avatar size="normal" />
      <View>{text}</View>
    </View>
  )
}
type Transfer = { session: Session; draft: ReturnType<typeof publicDraft> }
function Room({
  session,
  fresh,
  reset,
  active,
  carry
}: {
  session: Session
  fresh: boolean
  reset: () => void
  active: () => Session | undefined
  carry: { current?: Transfer }
}) {
  const { reload } = useContext(SessionContext)
  const [sharing, enable] = useState<import('@orange/contracts').Sharing>()
  const checkSharing = () => {
    void bus.call('sharing.capabilities', {}).then(
      (v) => {
        if (chat.session.current() && !hidden.current) enable(v)
      },
      () => enable(undefined)
    )
  }
  const hidden = useRef(false)
  useDidHide(() => {
    hidden.current = true
    enable(undefined)
    chat.clearAnswers()
  })
  useDidShow(() => {
    if (!hidden.current) return
    hidden.current = false
    checkSharing()
    void bus.call('session.open', {}).then(
      (next) => {
        if (chat.session.current() && !sameScope(session, next)) {
          chat.close()
          reload()
        } else if (!hidden.current) {
          for (const m of chat.messages) if (m.topic) void chat.refresh(m)
        }
      },
      () => {}
    )
  })
  const { sample } = useRouter().params
  const [, draw] = useReducer((n) => n + 1, 0)
  const [chat] = useState(
    () => new Chat(new Conversation(session, active), recognition, () => today()!, draw, bus)
  )
  const refreshNames = () => {
    void bus.call('family.roster', { familyId: session.familyId }).then(
      (r) => {
        if (chat.session.current())
          chat.childNames = Object.fromEntries(r.children.map((c) => [c.childId, c.nickname]))
      },
      () => {
        chat.childNames = {}
      }
    )
  }
  useEffect(checkSharing, [chat])
  useEffect(refreshNames, [chat])
  useDidShow(refreshNames)
  const seen = useRef(new Map<string, { card: Draft; token: number }>())
  useEffect(() => {
    if (!chat.session.current()) return
    for (const [id, prior] of seen.current) {
      if (chat.cards.has(id)) continue
      if (recent.token(id) === prior.token && !recent.remove(session, id)) warn('本机记录未能删除，请重试。')
      seen.current.delete(id)
    }
    for (const [id, c] of chat.cards) {
      const prior = seen.current.get(id)
      if (prior?.card === c) continue
      const token = prior?.token ?? recent.token(id)
      seen.current.set(id, { card: c, token })
      if (!prior && c.conversationId !== chat.session.conversationId) continue
      if (c.rows.length && !recent.put(session, c, token)) warn('本机无法留存记录，仍可继续编辑。')
    }
  })
  const [quoted, quote] = useState<string>()
  const quotedCard = quoted ? chat.cards.get(quoted) : undefined
  const switching = useRef(false)
  const transfer = useCallback(
    async (card: Draft, familyId: string) => {
      if (switching.current || !chat.session.current()) return
      switching.current = true
      try {
        const [roster, profile] = await Promise.all([
          bus.call('family.roster', { familyId: session.familyId }),
          bus.call('family.profile', { familyId: session.familyId })
        ])
        if (!chat.session.current() || chat.cards.get(card.cardId)?.editRev !== card.editRev) return
        const draft = publicDraft(card, [
          ...roster.children.map((c) => c.nickname),
          profile.name ?? '',
          ...roster.caregivers.flatMap((c) => [c.label, c.displayName ?? ''])
        ])
        const next = await selectHome(bus, familyId)
        if (!chat.session.current()) return
        if (next.actorId === session.actorId && next.familyId === familyId)
          carry.current = { session: next, draft }
        chat.close()
        reload()
      } catch {
        warn('换家没成功，请稍后再试。')
      } finally {
        switching.current = false
      }
    },
    [chat]
  )
  const [text, set] = useState(() => (fresh ? '' : (noticeExample(sample)?.text ?? '')))
  const [error, warn] = useState('')
  // 预览只跟随当前页面的消息对象，不进入会话、历史或重试请求。
  const [photos] = useState(() => new WeakMap<Message, string[]>())
  const [preview, showPreview] = useState<string>()
  const scrollTop = useRef(0)
  const [offset, position] = useState<number>()
  const lastOffset = useRef(0)
  const [keyboard, lift] = useState(0)
  const [reading, read] = useState(false)
  const pinned = useRef(true)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const last = chat.messages[chat.messages.length - 1]
  const jump = useCallback(
    (id = 'chat-end', immediate = false) => {
      clearTimeout(timer.current)
      chat.session.scrollAnchor = id
      const move = () => {
        if (!chat.session.current() || chat.session.scrollAnchor !== id) return
        // 统一用一次 scrollTop 定位，避免清空锚点后回跳到上次查看的卡片。
        const q = Taro.createSelectorQuery()
        q.select('.chat-inset').boundingClientRect()
        q.select(id === 'chat-end' ? '.chat-stream' : '.' + id).boundingClientRect()
        q.exec(([inset, node]) => {
          if (!chat.session.current() || chat.session.scrollAnchor !== id) return
          if (!inset || !node) return
          const y = scrollTarget(id === 'chat-end', inset.height, node.height, node.top - inset.top)
          lastOffset.current = lastOffset.current === y ? y + 0.1 : y
          position(lastOffset.current)
        })
      }
      if (immediate) move()
      else timer.current = setTimeout(move, 100)
    },
    [chat]
  )
  function latest(immediate = false) {
    pinned.current = true
    read(false)
    jump('chat-end', immediate)
  }
  useEffect(() => {
    const transfer = carry.current
    carry.current = undefined
    if (transfer && sameScope(transfer.session, session)) {
      if (transfer.draft) chat.importPublic(transfer.draft)
      else warn('已换家，私人内容未带入。')
    }
    const onKeyboard = ({ height }: { height: number }) => {
      lift(height)
      if (pinned.current) jump()
    }
    Taro.onKeyboardHeightChange?.(onKeyboard)
    return () => {
      Taro.offKeyboardHeightChange?.(onKeyboard)
      clearTimeout(timer.current)
      chat.close()
    }
  }, [])
  useUnload(() => chat.close())
  useEffect(() => {
    if (!last || !pinned.current) return
    jump(anchor(last, pinned.current))
  }, [last?.id, last?.reply])
  function send(photosIn: import('../../services/chat/media').SelectedPhoto[], transcript: string) {
    const parts = [text.trim(), transcript.trim()].filter(Boolean)
    const value = parts.join('\n')
    const image = photosIn.length > 0
    if (!value && !image) return false
    try {
      const prior = !image && chat.repeated(value, quotedCard?.cardId)
      if (image || transcript)
        void chat.sendParts(
          photosIn.map((p) => p.encoded),
          parts,
          quotedCard?.cardId
        )
      else void chat.send(value, undefined, quotedCard?.cardId)
      const sent = chat.messages[chat.messages.length - 1]
      if (image)
        photos.set(
          sent,
          photosIn.map((p) => p.preview)
        )
      quote(undefined)
      set('')
      warn('')
      if (prior) jump(prior.card ? 'card-' + prior.card : 'msg-' + prior.id)
      else latest()
      return true
    } catch {
      warn(value.length > 6000 ? '每次最多 6000 字，请分段发送。' : '写下要安排的事吧。')
      return false
    }
  }
  const font = screenFont()
  return (
    <View
      className={
        'chat-room' +
        (keyboard ? ' keyboard' : '') +
        (parseFloat(font?.fontSize ?? '17') > 19 ? ' large' : '')
      }
      style={{ ...font, height: 'calc(100vh - ' + keyboard + 'px)' }}
    >
      <PageHeader title="小橘整理" back />
      <RecentMenu session={session} chat={chat} reset={reset} jump={jump} warn={warn} reload={reload} />
      <ScrollView
        className="chat-stream"
        scrollY
        scrollTop={offset}
        onScroll={(e) => {
          const top = e.detail.scrollTop
          if (top < scrollTop.current - 3 && pinned.current) {
            // 键盘收起也会减小 scrollTop。先确认内容仍超出窗口，再显示浮层。
            pinned.current = false
            const query = Taro.createSelectorQuery()
            query.select('.chat-stream').boundingClientRect()
            query.select('.chat-inset').boundingClientRect()
            query.exec(([viewport, content]) => {
              if (!chat.session.current() || pinned.current) return
              const away = !viewport || !content || awayFromLatest(content.bottom, viewport.bottom)
              pinned.current = !away
              read(away)
            })
          }
          scrollTop.current = top
        }}
        onScrollToLower={() => {
          pinned.current = true
          read(false)
        }}
      >
        <View className="chat-inset">
          <Welcome />
          {chat.messages.map((m) => (
            <View key={m.id} className={'msg-' + m.id} id={'msg-' + m.id}>
              {m.turn?.parts[0].kind === 'image' && (
                <View className="chat-user">
                  {photos.has(m)
                    ? photos
                        .get(m)!
                        .map((pic, i) => (
                          <Image
                            key={i}
                            className="chat-sent-photo"
                            mode="aspectFit"
                            src={pic}
                            aria-label="查看发送的图片"
                            onClick={() => showPreview(pic)}
                          />
                        ))
                    : '[图片]'}
                  {__MOCK__ && <View className="hint">模拟春游</View>}
                  {m.text && <View>{m.text}</View>}
                </View>
              )}
              {m.turn?.parts[0].kind !== 'image' && m.text && (
                <View className="chat-user" aria-label={'我说' + m.text}>
                  {m.text}
                </View>
              )}
              <Reply text={m.reply} />
              {m.topic && (
                <View className="line-actions">
                  {m.answer?.url && (
                    <View
                      className="link query-detail"
                      aria-role="button"
                      onClick={() =>
                        m.answer?.url &&
                        (m.topic === 'schedule'
                          ? Taro.reLaunch({ url: m.answer.url })
                          : Taro.navigateTo({ url: m.answer.url }))
                      }
                    >
                      {m.answer.label}
                    </View>
                  )}
                  <View className="link query-refresh" aria-role="button" onClick={() => chat.refresh(m)}>
                    重新查看
                  </View>
                </View>
              )}
              {m.link && (
                <View className="link chat-anchor" aria-role="button" onClick={() => jump('card-' + m.link)}>
                  查看改动
                </View>
              )}
              {m.retry && (
                <View className="line-actions chat-retry">
                  <View className="link" onClick={() => set(m.text)}>
                    编辑原文
                  </View>
                  <View
                    className="link"
                    onClick={() =>
                      m.segments
                        ? chat.retryParts(
                            m,
                            (photos.get(m) ?? []).map((p) => p.split(',')[1])
                          )
                        : chat.retry(m)
                    }
                  >
                    重试（可能耗额度）
                  </View>
                </View>
              )}
              {m.choices?.[0]?.ids.map((id) => {
                const c = chat.cards.get(id)
                const row = c?.rows.find((r) => r.kind === 'meeting') ?? c?.rows[0]
                return (
                  c && (
                    <View
                      className="link chat-choice"
                      key={id}
                      aria-role="button"
                      onClick={() => chat.choose(m, id)}
                    >
                      <View>{c.title}</View>
                      <View>
                        {dayText(row?.date) || '日期待确认'} {row?.time}
                      </View>
                    </View>
                  )
                )
              })}
              {m.cards?.map((id) => {
                const c = chat.cards.get(id)
                return (
                  c && (
                    <ChatCard
                      key={id}
                      sharing={sharing}
                      chat={chat}
                      session={session}
                      card={c}
                      jump={jump}
                      quote={quote}
                      transfer={transfer}
                    />
                  )
                )
              })}
            </View>
          ))}
        </View>
      </ScrollView>
      <View className="chat-float">
        {reading && (
          <View className="chat-latest link" aria-role="button" onClick={() => latest(true)}>
            回到最新 ↓
          </View>
        )}
      </View>
      {error && <View className="problem">{error}</View>}
      <View>
        {quotedCard && (
          <View className="line-actions chat-reference">
            <View>引用 · {quotedCard.title}</View>
            <View className="link" onClick={() => quote(undefined)}>
              取消
            </View>
          </View>
        )}
      </View>
      <ChatComposer
        text={text}
        set={set}
        send={send}
        manual={() => {
          chat.manual()
          latest()
        }}
        current={chat.session.current}
        warn={warn}
      />
      {preview && (
        <View
          className="chat-preview"
          style={{ paddingTop: (Taro.getMenuButtonBoundingClientRect().bottom || 88) + 8 + 'px' }}
          catchMove
        >
          <MovableArea className="chat-zoom" scaleArea>
            <MovableView className="chat-zoom" direction="all" scale scaleMin={1} scaleMax={5}>
              <Image
                className="chat-zoom"
                src={preview}
                mode="aspectFit"
                onClick={() => showPreview(undefined)}
              />
            </MovableView>
          </MovableArea>
          <View className="chat-preview-close link" aria-role="button" onClick={() => showPreview(undefined)}>
            关闭
          </View>
        </View>
      )}
    </View>
  )
}
export default function Notice() {
  const { session, error, reload } = useContext(SessionContext)
  const [room, restart] = useReducer((n: number) => n + 1, 0)
  const carry = useRef<Transfer>()
  const live = useRef(session)
  live.current = session
  if (!__CHAT__) return <Legacy />
  if (!session)
    return (
      <View>
        <PageHeader title="小橘整理" back />
        {error ? (
          <View className="link center" aria-role="button" onClick={reload}>
            暂时没连上，点此重试
          </View>
        ) : (
          <View className="chat-loading" aria-live="polite">
            <Image src={orange} mode="aspectFit" aria-hidden />
            <View>小橘来啦</View>
          </View>
        )}
      </View>
    )
  return (
    <Room
      key={[session.actorId, session.familyId, session.membershipGeneration, room].join(':')}
      fresh={room > 0}
      reset={restart}
      session={session}
      carry={carry}
      active={() => live.current}
    />
  )
}
