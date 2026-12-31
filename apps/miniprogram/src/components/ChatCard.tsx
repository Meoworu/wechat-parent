import { memo, useContext, useRef, useState } from 'react'
import type { TaskView } from '@orange/contracts'
import { choices } from '../services/chat/invitation'
import { familyPath, originalTask } from '../pages/help/routes'
import { Avatar } from './Avatar'
import { CardStatus } from './CardStatus'
import { CardActions } from './CardActions'
import { Textarea, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import type { ReviewItem, Session, CardKind } from '@orange/contracts'
import { bus, today } from '../services'
import { SessionContext } from '../services/session'
import { familyName } from '../services/roster'
import { newId } from '../services/write'
import { editRow, itemOf, reviewOf, type ChatCard as Draft } from '../services/chat/card'
import { activityPlan, groups, hintsOf, plansOf, withPlans } from '../services/chat/group'
import { recent } from '../services/chat/local'
import { applyReviewed, correctList, patchesFor } from '../services/chat/change'
import { ChangeReview } from './ChangeReview'
import { prepareList } from '../services/chat/list'
import { ChatSave } from '../services/chat/save'
import type { Chat } from '../services/chat/turn'
import { HomePlans } from './HomePlans'
import { PreparationRows } from './Preparation'
import { ItemEditor, PublicItems } from './PublicItems'
import { SelectionSheet } from './SelectionSheet'
import { kindNames, missingFor } from '../services/chat/merge'
import { ActionIcon } from './ActionIcon'

export const ChatCard = memo(function ChatCard({
  sharing,
  chat,
  card,
  session,
  jump,
  quote,
  transfer
}: {
  sharing?: import('@orange/contracts').Sharing
  chat: Chat
  card: Draft
  session: Session
  jump: (id: string) => void
  quote: (id: string) => void
  transfer: (card: Draft, familyId: string) => void
}) {
  const [editing, edit] = useState<ReviewItem>()
  const [preparing, setPreparing] = useState(false)
  const [ended, end] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const { reload } = useContext(SessionContext)
  const joined = useRef(0)
  const save = useRef<ChatSave>()
  const { cardId: id, rows, locked, bindings } = card
  const update = (next: Draft) => {
    warn('')
    chat.update(next)
  }
  const review = {
    title: card.title,
    reviewedItems: rows.map(itemOf),
    sourceId: '',
    revision: 0,
    preparation: card.preparation
  }
  const child = activityPlan(card)?.childId
  const { directory } = useContext(SessionContext)
  const target = familyName(session, session.familyId, directory)
  function start(item?: ReviewItem) {
    if (locked || preparing) return
    edit(item ?? { itemId: newId(), kind: 'item', title: '', date: today(), scope: 'home' })
    jump('card-' + id)
  }
  async function correct() {
    if (busy || !chat.session.current() || !card.proposal) return
    wait(true)
    try {
      const review = await correctList(bus, session, card, chat.session.current, newId())
      if (!chat.session.current()) return
      update({
        ...card,
        proposal: undefined,
        bindings: { ...bindings, revision: review.revision },
        rows: review.reviewedItems.map((r) => ({ ...r, origin: 'message', manualFields: [], fieldRev: {} })),
        changed: '已更新来源，请核对公开内容。'
      })
      await Taro.navigateTo({
        url: '/pages/preview/index?source=' + review.sourceId + '&version=' + review.revision
      })
    } catch {
      warn('更正未确认，请重新查看原清单。')
    } finally {
      wait(false)
    }
  }
  async function publish() {
    if (busy || preparing || editing || !chat.session.current() || chat.cards.get(id) !== card) return
    const draftRef = card.draftRef ?? 'chat_' + newId() + '_' + newId()
    wait(true)
    warn('')
    chat.update({ ...card, draftRef, locked: true })
    try {
      const next = await prepareList(bus, session, card, chat.session.current, draftRef)
      if (!chat.session.current()) return
      chat.update(next)
      await Taro.navigateTo({
        url: '/pages/preview/index?source=' + next.bindings.sourceId + '&version=' + next.bindings.revision
      })
    } catch {
      if (chat.session.current()) {
        if (!chat.cards.get(id)?.bindings.sourceId) chat.update({ ...card, draftRef })
        warn('请核对公共事项，确认时间地点后再试。')
      }
    } finally {
      wait(false)
    }
  }
  const [options, selectTasks] = useState<TaskView[]>([])
  async function open(t: TaskView) {
    if (!chat.session.current()) return
    const input = { familyId: session.familyId, taskId: t.taskId }
    const live = chat.cards.get(id)
    if (!live) return
    const help = card.kind === 'help'
    const state = help ? undefined : await bus.call('activity.status', input)
    if (!chat.session.current()) return
    update({
      ...live,
      bindings: {
        ...live.bindings,
        taskId: t.taskId,
        taskVersion: t.version,
        activityId: state?.activityId,
        requestId: t.handoffId
      }
    })
    const url = help
      ? t.help || t.done
        ? originalTask(t.taskId)
        : familyPath('preview', input.familyId, t.taskId)
      : state?.ref
        ? '/pages/activity/index?ref=' + state.ref
        : '/pages/activity/preview?family=' + input.familyId + '&id=' + t.taskId
    await Taro.navigateTo({ url })
  }
  const running = useRef(false)
  async function outside() {
    if (running.current || busy || !chat.session.current()) return
    if (missingFor(card).length && !bindings.copyId) {
      warn('请先补充' + missingFor(card).join('、'))
      return
    }
    running.current = true
    try {
      if (!bindings.copyId || card.pendingSave) await join()
      const next = chat.cards.get(id)
      if (!chat.session.current() || !next?.bindings.copyId || next.pendingSave) return
      const ts = await choices(bus, session.familyId, next.bindings.copyId)
      if (!chat.session.current()) return
      const item = ts.find((t) => t.taskId === next.bindings.taskId)
      if (item || ts.length === 1) await open(item ?? ts[0])
      else selectTasks(ts)
    } catch {
      warn('请重新核对已保存的日程。')
    } finally {
      running.current = false
    }
  }
  async function join() {
    if (busy || preparing || editing || !chat.session.current() || chat.cards.get(id) !== card) return
    if (card.originalCardId) {
      jump('card-' + card.originalCardId)
      return
    }
    if ((bindings.copyId && !card.pendingSave) || save.current?.status === 'stale') {
      if (Date.now() - joined.current < 500) return
      await Taro.reLaunch({ url: '/pages/home/index' })
      return
    }
    try {
      reviewOf(card)
    } catch {
      warn('请核对标题、事项和冲突时间')
      jump('card-' + id)
      return
    }
    wait(true)
    warn('')
    if (!locked && save.current?.status === 'failed' && !save.current.matches(card)) save.current = undefined
    save.current ??= new ChatSave(bus, session, chat.session.current, card.draftRef)
    const pending = { ...card, draftRef: save.current.draftRef, locked: true, pendingSave: true }
    const savedKey = recent.put(session, pending, recent.token(id))
    if (!savedKey) warn('本机无法留存，离开前请核对日程。')
    chat.update(pending)
    try {
      await save.current.submit(card)
      if (!chat.session.current()) return
      if (save.current.ready) joined.current = Date.now()
      chat.update({
        ...pending,
        bindings: save.current.bindings,
        steps: save.current.steps,
        pendingSave: !save.current.ready
      })
      if (!save.current.ready) warn('还有事项没加完，请继续。')
    } catch (e) {
      if (!chat.session.current()) return
      const code = (e as { code?: string }).code
      if (code === 'FORBIDDEN' || code === 'LINK_UNAVAILABLE') {
        chat.close()
        reload()
        return
      }
      const status = save.current.status
      const safeToEdit =
        !save.current.bindings.sourceId &&
        !save.current.steps.some((s) => ['unknown', 'running', 'succeeded'].includes(s.status))
      if (safeToEdit && (status === 'failed' || status === 'stale')) {
        if (status === 'stale') save.current = undefined
        chat.update({ ...card, locked: false })
      } else
        chat.update({
          ...pending,
          bindings: save.current.bindings,
          steps: save.current.steps,
          pendingSave: !save.current.ready
        })
      warn(
        status === 'stale'
          ? '内容有变化，请核对日程。'
          : status === 'failed'
            ? '还没加上，请重试。'
            : '结果还没取回，请核对。'
      )
    } finally {
      wait(false)
    }
  }
  const ready = save.current?.ready || !!(bindings.copyId && !card.pendingSave)
  const missing = missingFor(card)
  return (
    <View className={'chat-card card-' + id} id={'card-' + id}>
      <View className="chat-heading">
        <Textarea
          className="chat-title"
          autoHeight
          maxlength={80}
          value={card.title}
          aria-label="日程标题"
          disabled={locked || !!editing}
          placeholder="填个标题"
          onInput={(e) => update({ ...card, title: e.detail.value, editRev: card.editRev + 1 })}
        />
        {!locked && !editing && (
          <View
            className="link"
            aria-role="button"
            aria-label={'删除草稿' + card.title}
            onClick={() => chat.remove(id)}
          >
            删除草稿
          </View>
        )}
      </View>
      {editing ? (
        <ItemEditor
          key={editing.itemId}
          item={editing}
          privateOnly={editing.scope === 'home'}
          cancel={() => edit(undefined)}
          remove={
            rows.some((r) => r.itemId === editing.itemId)
              ? () => {
                  update(editRow(card, editing, true))
                  edit(undefined)
                }
              : undefined
          }
          save={(value) => {
            update(editRow(card, value))
            edit(undefined)
          }}
        />
      ) : (
        <>
          <View className="line-actions chat-kind">
            <SelectionSheet<CardKind>
              title="选择卡片类型"
              disabled={preparing || (!!locked && !ready)}
              triggerClassName="link chat-type choice"
              trigger={kindNames[card.kind] + ' · ' + groups(card).length + ' 件'}
              onSelect={(kind) => {
                if (kind !== card.kind) chat.changeKind(id, kind)
              }}
            >
              {(choose) =>
                (Object.keys(kindNames) as CardKind[]).map((kind) => (
                  <View
                    key={kind}
                    className={'person-item kind-option' + (kind === card.kind ? ' active' : '')}
                    onClick={() => choose(kind)}
                  >
                    <View className="person-name">{kindNames[kind]}</View>
                    <View className="person-mark" />
                  </View>
                ))
              }
            </SelectionSheet>
            <View className="link chat-quote" aria-role="button" onClick={() => quote(id)}>
              引用
            </View>
          </View>
          {card.kind === 'list' && <View className="hint">老师要求</View>}
          {card.proposal && (
            <View className="chat-diff">
              <View>{card.proposal.scope === 'home' ? '我家日程 · 待确认' : '建议修改'}</View>
              {card.proposal.changes.map((d, i) => (
                <View key={i}>
                  {d.before} → {d.after}
                </View>
              ))}
              <View
                className="link"
                onClick={() => update({ ...card, proposal: undefined, changed: undefined })}
              >
                保留原样
              </View>
              {bindings.copyId && !bindings.activityId && (
                <ChangeReview
                  session={session}
                  input={{ familyId: session.familyId, copyId: bindings.copyId, patches: patchesFor(card) }}
                  applied={(p, keep) => {
                    update({
                      ...card,
                      proposal: undefined,
                      changed: '已核对我家安排',
                      bindings: { ...bindings, copyVersion: p.copyVersion + 1 },
                      rows: applyReviewed(card.rows, p.changes, keep)
                    })
                  }}
                />
              )}
              {sharing?.list && card.kind === 'list' && bindings.sourceId && (
                <View aria-role="button" className="link correct-list" onClick={correct}>
                  更正原清单并预览
                </View>
              )}
            </View>
          )}
          {card.changed && <View className="chat-change">{card.changed}</View>}
          <PublicItems
            title={card.title}
            items={rows}
            edit={locked || preparing ? undefined : (i) => start(rows[i])}
            removeCheck={locked || preparing ? undefined : (i) => update(editRow(card, rows[i], true))}
          />
          {!locked && rows.length < 30 && (
            <View className="link chat-more" aria-role="button" onClick={() => start()}>
              <ActionIcon name="add" />
              加一件
            </View>
          )}
          {!ready && rows.length > 0 && (
            <>
              <PreparationRows
                key={child ?? 'auto'}
                disabled={locked}
                chatChild={child}
                review={review}
                hints={hintsOf(card)}
                chatRevision={card.editRev}
                editing={setPreparing}
                change={(preparation) => {
                  const live = chat.cards.get(id)
                  if (live && !live.locked && live.editRev === card.editRev)
                    chat.update({ ...live, preparation })
                }}
              />
              <HomePlans
                title={card.title}
                familyId={session.familyId}
                items={rows}
                plans={plansOf(card)}
                disabled={!!locked || preparing}
                change={(plans, names) =>
                  update({ ...withPlans(card, plans), childNames: names ?? card.childNames })
                }
              />
            </>
          )}
          {rows.length > 0 && (
            <>
              {!locked && session.familyIds.length > 1 && (
                <SelectionSheet<string>
                  title="换家后只保留公共事项"
                  triggerClassName="link choice"
                  trigger="换个家庭"
                  onSelect={(fid) => transfer(card, fid)}
                >
                  {(choose) =>
                    session.familyIds
                      .filter((fid) => fid !== session.familyId)
                      .map((fid) => (
                        <View className="person-item" key={fid} onClick={() => choose(fid)}>
                          <Avatar value={directory?.find((d) => d.familyId === fid)?.avatar} />
                          {familyName(session, fid, directory)}
                        </View>
                      ))
                  }
                </SelectionSheet>
              )}
              <View className="hint">
                {card.originalCardId ? '原日程' : ready ? '已加入' : '保存到'} · {target}
              </View>
              {card.kind !== 'home' && (
                <View className="hint">
                  {card.kind === 'activity'
                    ? ready || card.originalCardId
                      ? '邀请只展示你核对过的公开内容。'
                      : '邀请会先加入我家，再由你分享。'
                    : card.kind === 'help'
                      ? '先加入我家，接手前需家人确认。'
                      : '只发布公共事项，不会自动加入我家。'}
                </View>
              )}
              {!locked && missing.length > 0 && (
                <View
                  className="link chat-missing"
                  onClick={() => {
                    const roots = groups(card).map((g) => rows[g.index])
                    start(roots.find((r) => r.kind === 'meeting') ?? roots[0])
                  }}
                >
                  补充{missing.join('、')}
                </View>
              )}
              {error && <View className="problem">{error}</View>}
              <SelectionSheet<TaskView>
                title="选择一件安排"
                visible={!!options.length}
                onDismiss={() => selectTasks([])}
                trigger={null}
                onSelect={(t) => {
                  selectTasks([])
                  void open(t).catch(() => warn('请重新核对日程。'))
                }}
              >
                {(choose) =>
                  options.map((t) => (
                    <View className="person-item" key={t.taskId} onClick={() => choose(t)}>
                      {t.title}　{t.sourceFacts?.date} {t.sourceFacts?.time}
                    </View>
                  ))
                }
              </SelectionSheet>
              {((card.kind === 'list' && bindings.sourceId) ||
                (card.kind !== 'home' && card.kind !== 'list' && bindings.taskId)) && (
                <CardStatus card={card} chat={chat} session={session} ended={end} />
              )}
              <CardActions
                ended={ended}
                card={card}
                status={
                  busy
                    ? 'running'
                    : (save.current?.status ?? (ready ? 'succeeded' : card.pendingSave ? 'unknown' : 'idle'))
                }
                disabled={preparing}
                join={join}
                outside={
                  card.originalCardId || card.kind === 'home' || !sharing?.[card.kind]
                    ? undefined
                    : card.kind === 'list'
                      ? publish
                      : outside
                }
              />
            </>
          )}
        </>
      )}
    </View>
  )
})
