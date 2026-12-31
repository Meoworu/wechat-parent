import { PreparationRows } from '../../components/Preparation'
import { ActionIcon } from '../../components/ActionIcon'
import { HomePlans } from '../../components/HomePlans'
import { ReviewHint } from '../../components/AgentHint'
import { useContext, useEffect, useRef, useState } from 'react'
import Taro, { useRouter } from '@tarojs/taro'
import { Button, Textarea, View } from '@tarojs/components'
import {
  activityGroups,
  CommandError,
  pending,
  type ClaimPlan,
  type Hint,
  type Review,
  type ReviewItem,
  type Session
} from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { ItemEditor, PublicItems } from '../../components/PublicItems'
import { SessionContext } from '../../services/session'
import { bus } from '../../services'
import { familyName } from '../../services/roster'
import { newId } from '../../services/write'
import { aiHandoff, reviewRoute } from '../../services/ai-handoff'
import { AiReviewSession } from '../../services/ai-review'
import { editableNotice, nativePageId, takeDraft } from '../../services/review'

export default function ReviewPage() {
  const { params } = useRouter()
  const route = reviewRoute(params)
  return (
    <Sheet title="核对清单">
      {route === 'ai' ? (
        <CardReview />
      ) : route === 'invalid' ? (
        <Unavailable />
      ) : (
        <OrdinaryReview draft={params.draft} source={params.source} />
      )}
    </Sheet>
  )
}

function Unavailable({ expired = false }: { expired?: boolean }) {
  return (
    <View className="sheet">
      <View className="problem">
        {expired ? '草稿已过期，请重新整理通知。' : '清单暂时无法打开，请重新整理通知。'}
      </View>
      <View className="dock action-pair">
        <Button className="action secondary" onClick={() => Taro.reLaunch({ url: '/pages/home/index' })}>
          查看我家待办
        </Button>
        <Button className="action" onClick={() => Taro.redirectTo({ url: '/pages/notice/index' })}>
          <ActionIcon name="edit" />
          手动整理
        </Button>
      </View>
    </View>
  )
}

function CardReview() {
  const { session, error, reload } = useContext(SessionContext)
  const [generation] = useState(aiHandoff.generation)
  const [id] = useState(nativePageId)
  const [expired, expire] = useState(false)
  // 页面可早于会话启动。切家后即使新会话立即就绪，也不能复用旧页的编辑状态。
  useEffect(() => () => aiHandoff.discard(id), [id])
  useEffect(() => {
    if (session) return
    const timer = setTimeout(() => {
      aiHandoff.discard(id)
      expire(true)
    }, 60000)
    return () => clearTimeout(timer)
  }, [id, session])
  if (generation !== aiHandoff.generation || expired || !aiHandoff.supported || id === undefined)
    return <Unavailable />
  if (error)
    return (
      <View className="sheet inline-error" onClick={reload}>
        家庭服务未连接，点此重试
      </View>
    )
  if (!session) return <View className="sheet hint">正在打开清单…</View>
  return (
    <BoundCard
      key={JSON.stringify([session.actorId, session.familyId, session.membershipGeneration])}
      id={id}
      session={session}
    />
  )
}

function BoundCard({ id, session }: { id: string | number; session: Session }) {
  function unavailable(error: unknown): error is CommandError {
    return error instanceof CommandError && (error.code === 'FORBIDDEN' || error.code === 'LINK_UNAVAILABLE')
  }
  const [card, show] = useState<AiReviewSession>()
  const [failed, fail] = useState(false)
  const [expired, expire] = useState(false)
  const [retry, setRetry] = useState<AiReviewSession>()
  useEffect(() => {
    let active = true
    const generation = aiHandoff.generation
    const current = () => active && generation === aiHandoff.generation
    const leave = aiHandoff.wait(id, async (payload) => {
      if (!current()) return
      let page: AiReviewSession | undefined
      try {
        page = new AiReviewSession(bus, session, payload, current)
        await page.resolve()
        if (current()) show(page)
      } catch (e) {
        if (!current()) return
        if (!page || unavailable(e)) {
          expire(!!page?.expired && e instanceof CommandError && e.code === 'LINK_UNAVAILABLE')
          fail(true)
        } else if (page.expired) setRetry(page)
        else show(page)
      }
    })
    return () => {
      active = false
      leave()
    }
  }, [id, session])
  if (failed) return <Unavailable expired={expired} />
  if (retry)
    return (
      <View
        className="sheet inline-error"
        onClick={async () => {
          setRetry(undefined)
          try {
            await retry.resolve()
            if (retry.current()) show(retry)
          } catch (e) {
            if (!retry.current()) return
            if (unavailable(e)) {
              expire(e.code === 'LINK_UNAVAILABLE')
              fail(true)
            } else setRetry(retry)
          }
        }}
      >
        暂时无法查找已保存的清单，点此重试
      </View>
    )
  if (!card) return <View className="sheet hint">正在打开清单…</View>
  return <Checklist initial={card.review} familyId={session.familyId} ai={card} />
}

function OrdinaryReview({ draft, source }: { draft?: string; source?: string }) {
  const { session } = useContext(SessionContext)
  const [generation] = useState(aiHandoff.generation)
  const [initial] = useState(() => (draft ? takeDraft(draft) : undefined))
  const [review, setReview] = useState<Review>()
  const [failed, fail] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!session || generation !== aiHandoff.generation) return
    let active = true
    if (initial) setReview(editableNotice(initial))
    else if (source)
      bus.call('source.read', { familyId: session.familyId, sourceId: source }).then(
        (value) => {
          if (active) setReview(value)
        },
        () => {
          if (active) fail(true)
        }
      )
    else fail(true)
    return () => {
      active = false
    }
  }, [initial, source, session, attempt, generation])
  if (generation !== aiHandoff.generation) return <Unavailable />
  return (
    <>
      {failed && (
        <View
          className="sheet inline-error"
          onClick={() => {
            fail(false)
            retry(attempt + 1)
          }}
        >
          清单暂时无法打开，点此重试
        </View>
      )}
      {session && review && <Checklist initial={review} hints={initial?.hints} familyId={session.familyId} />}
    </>
  )
}

function Checklist({
  initial,
  familyId,
  ai,
  hints
}: {
  hints?: Hint[]
  initial: Review
  familyId: string
  ai?: AiReviewSession
}) {
  const [preparing, editingPrep] = useState(false)
  const [plans, setPlans] = useState<ClaimPlan[]>([])
  const card = ai?.card
  const { session: activeSession, directory } = useContext(SessionContext)
  const family = activeSession ? familyName(activeSession, familyId, directory) : '我的家庭'
  const [blocked, block] = useState<'FORBIDDEN' | 'LINK_UNAVAILABLE'>()
  const [unverified, verifyLater] = useState(!!ai && !ai.verified)
  const sending = useRef(false)
  const [review, set] = useState(initial)
  const [editing, edit] = useState<number | undefined>(initial.reviewedItems.length ? undefined : 0)
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const operation = useRef(newId())
  const claimId = useRef(newId())
  const dirty = useRef(!initial.sourceId)
  const rows = review.reviewedItems
  const homeRows = rows.filter((row) => row.scope === 'home')
  const previousPreparation = useRef(review.preparation)
  if (review.preparation) previousPreparation.current = review.preparation
  const open = rows.filter((row) => row.scope === 'public')
  function change(changes: Partial<Review>) {
    if (changes.reviewedItems) setPlans([])
    set({
      ...review,
      ...changes,
      ...(!review.sourceId && (changes.title !== undefined || changes.reviewedItems)
        ? { preparation: undefined }
        : {})
    })
    dirty.current = true
    operation.current = newId()
    claimId.current = newId()
    warn('')
  }
  async function submit(share: boolean) {
    if (sending.current) return
    if (preparing) return warn('请先完成建议编辑或取消')
    if (ai && unverified) {
      sending.current = true
      wait(true)
      try {
        const latest = await ai.resolve()
        if (!ai.current()) return
        if (latest.sourceId) {
          set(latest)
          setPlans([])
          warn('已找到原清单，请重新核对')
        }
        verifyLater(false)
      } catch (e) {
        handleFailure(e)
      } finally {
        sending.current = false
        wait(false)
      }
      return
    }
    if (!review.title.trim()) return warn('请填写清单标题')
    if (!rows.length) return warn('请先添加事项')
    if (share && !open.length) return warn('没有可分享的内容，请补充公共事项')
    if (share && open.some((row) => pending(row))) return warn('请补全待确认项，或将它设为仅我家可见')
    sending.current = true
    wait(true)
    warn('')
    try {
      let saved = review
      if (ai) {
        const result = await ai.submit(review, share ? 'preview' : 'join', plans)
        if (!ai.current()) return
        saved = ai.review
        set(saved)
        if (result === 'changed') {
          setPlans([])
          return warn('清单有更新，请核对后再操作')
        }
        if (result === 'creating') return warn('清单正在准备中，请稍后再查看')
        if (result === 'ready') {
          await Taro.reLaunch({ url: '/pages/home/index' })
          return
        }
      } else if (dirty.current) {
        saved = await bus.call('source.save', {
          ...review,
          sourceId: review.sourceId || undefined,
          familyId,
          operationId: operation.current
        })
        set(saved)
        dirty.current = false
      }
      if (share) {
        await Taro.navigateTo({
          url: '/pages/preview/index?source=' + saved.sourceId + '&version=' + saved.revision
        })
      } else {
        const input = {
          familyId,
          sourceId: saved.sourceId,
          expectedVersion: saved.revision,
          operationId: claimId.current,
          plans
        }
        const result = await bus.call('checklist.claim', input)
        if (result.state === 'ready') await Taro.reLaunch({ url: '/pages/home/index' })
        else warn('清单还没准备好，请重试')
      }
    } catch (e) {
      handleFailure(e)
    } finally {
      sending.current = false
      wait(false)
    }
  }
  function handleFailure(e: unknown) {
    if (ai && !ai.current()) return
    if (ai && e instanceof CommandError && (e.code === 'FORBIDDEN' || e.code === 'LINK_UNAVAILABLE'))
      return block(e.code)
    if (
      !review.sourceId &&
      review.preparation &&
      e instanceof CommandError &&
      e.code === 'STALE_VERSION' &&
      !ai
    ) {
      set({ ...review, preparation: undefined })
      operation.current = newId()
      return warn('家庭设置有变化，请核对最新建议后重试')
    }
    warn(
      e instanceof CommandError && e.code === 'STALE_VERSION'
        ? '清单有更新，请重新打开核对'
        : ai
          ? '暂时无法确认结果，点原按钮重试'
          : '没保存好，点原按钮重试'
    )
  }
  if (blocked) return <Unavailable expired={blocked === 'LINK_UNAVAILABLE'} />
  if (ai?.claim)
    return (
      <View className="sheet">
        <View className="section content-title">{review.title}</View>
        <View className="hint">
          {ai.claim.state === 'ready'
            ? '已加入' + family + '，分工和打卡进度已保留。'
            : family + '的清单正在准备中，请稍后查看。'}
        </View>
        <View className="dock">
          {error && <View className="problem">{error}</View>}
          <Button className="action" disabled={busy} onClick={() => submit(false)}>
            {ai.claim.state === 'ready' ? '查看我家清单' : '刷新进度'}
          </Button>
        </View>
      </View>
    )
  if (editing !== undefined) {
    const item = rows[editing]
    return (
      <ItemEditor
        dateHint={item && !item.date ? card?.hints.get(item.itemId) : undefined}
        item={item ?? { itemId: newId(), title: '', kind: 'item', scope: 'public' }}
        cancel={() => edit(undefined)}
        remove={
          item &&
          (() => {
            change({ reviewedItems: rows.filter((_, i) => i !== editing) })
            edit(undefined)
          })
        }
        save={(row) => {
          const next = rows.slice()
          next[editing] = row
          change({ reviewedItems: next })
          edit(undefined)
        }}
      />
    )
  }
  return (
    <View className="sheet">
      <Textarea
        className="list-title"
        autoHeight
        maxlength={-1}
        disabled={busy}
        aria-label="清单标题"
        value={review.title}
        placeholder="清单标题"
        onInput={(e) => change({ title: e.detail.value })}
      />
      <View className="hint">
        {card
          ? '微信 AI · ' + family + ' · 点事项修改，预览不会加入待办。'
          : family + ' · 点事项核对时间、地点。家里的安排请设为仅我家可见。'}
      </View>
      {card?.crossedDay && rows.some((row) => !row.date && card.hints.has(row.itemId)) && (
        <View className="problem">通知已跨日，请按原通知重新确认日期。</View>
      )}
      <View className="section">
        老师要求{open.length ? ' · ' + activityGroups(review.title, open).length + ' 件' : ''}
      </View>
      <PublicItems
        title={review.title}
        items={open}
        dateHints={card?.hints}
        removeCheck={(i) => {
          if (!busy && !preparing) change({ reviewedItems: rows.filter((r) => r !== open[i]) })
        }}
        edit={(i) => {
          if (!busy && !preparing) edit(rows.indexOf(open[i]))
        }}
      />
      {rows.length !== open.length && (
        <>
          <View className="section">我家安排</View>
          <PublicItems
            title={review.title}
            items={homeRows}
            removeCheck={(i) => {
              if (!busy && !preparing) change({ reviewedItems: rows.filter((r) => r !== homeRows[i]) })
            }}
            edit={(i) => {
              if (!busy && !preparing) edit(rows.indexOf(homeRows[i]))
            }}
          />
        </>
      )}
      <View
        className="link"
        aria-role="button"
        onClick={() => {
          if (!busy && !preparing) edit(rows.length)
        }}
      >
        <ActionIcon name="add" />
        加一件
      </View>
      <PreparationRows
        editing={editingPrep}
        review={review}
        hints={rows === initial.reviewedItems ? hints : undefined}
        disabled={busy}
        change={(preparation) => {
          const old = previousPreparation.current
          if (
            !review.preparation &&
            preparation &&
            old &&
            old.scene === preparation.scene &&
            old.childId === preparation.childId
          )
            preparation.decisions = preparation.decisions.map(
              (d) => old.decisions.find((r) => r.actionKey === d.actionKey && r.state !== 'kept') ?? d
            )
          change({ preparation })
        }}
      />
      {(!initial.sourceId || ai) && (
        <>
          <HomePlans
            title={review.title}
            familyId={familyId}
            items={rows}
            plans={plans}
            disabled={busy}
            change={(next) => {
              setPlans(next)
              claimId.current = newId()
            }}
          />
          {activityGroups(review.title, rows).map(({ index: i, title }) => {
            const row = { ...rows[i], title }
            const plan = plans.find((p) => p.index === i)
            return !pending(row) && (plan?.homeSchedule || (row.time && row.kind !== 'deadline')) ? (
              <ReviewHint key={row.itemId} familyId={familyId} row={row} plan={plan} />
            ) : null
          })}
        </>
      )}
      {!ai && initial.sourceId && (
        <View className="hint">修改用于下次分享，已加入的待办和旧卡保持原样。</View>
      )}
      <View className="dock">
        {error && <View className="problem">{error}</View>}
        {unverified && <View className="problem">暂时无法核验家庭，可继续修改，重试后再提交。</View>}
        <View className="action-pair">
          {!unverified && (
            <Button className="action secondary" disabled={busy} onClick={() => submit(true)}>
              <ActionIcon name="share" />
              预览分享
            </Button>
          )}
          <Button className="action" disabled={busy} onClick={() => submit(false)}>
            {!busy && !unverified && (ai || !initial.sourceId) && <ActionIcon name="add" />}
            {busy ? '处理中…' : unverified ? '重新核验' : !ai && initial.sourceId ? '回到我家' : '加入我家'}
          </Button>
        </View>
      </View>
    </View>
  )
}
