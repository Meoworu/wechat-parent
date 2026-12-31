import { personLabel } from '../services/roster'
import { TripPreparation } from './TripPreparation'
import { mergePreparation } from '../services/chat/preparation'
import { useContext, useEffect, useRef, useState } from 'react'
import { View, Textarea, Picker, Button } from '@tarojs/components'
import {
  activityGroups,
  preparationIndex,
  phaseNames,
  retained,
  type PreparationDraft,
  type Suggestion,
  type Roster,
  type Hint,
  type Review,
  type Input
} from '@orange/contracts'
import { SessionContext } from '../services/session'
import { bus, today } from '../services'
import { newId } from '../services/write'
import { dayText } from './PublicItems'
import { PersonPicker } from './PersonPicker'
import { ActionIcon } from './ActionIcon'
import './Preparation.scss'

type Props = {
  chatChild?: string
  chatRevision?: number
  editing?: (value: boolean) => void
  review?: Review
  hints?: Hint[]
  copyId?: string
  disabled?: boolean
  change?: (draft: PreparationDraft | undefined) => void
  refresh?: () => void
}
export function PreparationRows({
  chatChild,
  chatRevision,
  editing,
  review,
  hints,
  copyId,
  disabled,
  change,
  refresh
}: Props) {
  const { session } = useContext(SessionContext)
  const [local, setLocal] = useState<PreparationDraft>()
  const [roster, setRoster] = useState<Roster>()
  const [saving, wait] = useState(false)
  const [editor, edit] = useState<Suggestion>()
  useEffect(() => {
    editing?.(!!editor || saving)
    return () => editing?.(false)
  }, [editor, saving])
  const [selected, select] = useState(review?.preparation?.childId)
  const child = chatChild ?? selected
  const [notice, warn] = useState('')
  const [retry, again] = useState(0)
  const [loading, load] = useState(false)
  const request = useRef<Input<'preparation.apply'>>()
  const data = review?.preparation ?? local
  const familyId = session?.familyId
  const key = JSON.stringify([
    familyId,
    session?.actorId,
    session?.membershipGeneration,
    child,
    retry,
    chatRevision,
    hints,
    copyId,
    review?.title,
    review?.reviewedItems
  ])
  const current = useRef(key)
  current.current = key
  const busy = disabled || saving
  const blocked = useRef(busy)
  blocked.current = busy
  const update = (p: PreparationDraft | undefined) => {
    if (change) change(p)
    else setLocal(p)
  }
  useEffect(() => {
    if (!familyId) return
    let active = true
    bus.call('family.roster', { familyId }).then(
      (r) => {
        if (active) setRoster(r)
      },
      () => {}
    )
    return () => {
      active = false
    }
  }, [familyId])
  const applied = useRef('')
  const latest = useRef(review?.preparation)
  latest.current = review?.preparation
  useEffect(() => {
    if (review?.preparation && (chatRevision === undefined || applied.current === key)) {
      load(false)
      return
    }
    if (!familyId || (!copyId && !review?.reviewedItems.length)) return
    let active = true
    load(true)
    const timer = setTimeout(() => {
      const input = copyId
        ? { familyId, copyId, childId: child }
        : {
            familyId,
            childId: child,
            hints,
            notice: {
              title: review!.title,
              items: review!.reviewedItems.map(({ itemId, scope, ...fact }) => fact)
            }
          }
      bus
        .call('preparation.preview', input)
        .then(
          (p) => {
            if (!active || blocked.current || current.current !== key) return
            request.current = p.resume
            if (child && p.childId !== child) return
            applied.current = key
            update(
              p.resume?.preparation ?? (chatRevision === undefined ? p : mergePreparation(latest.current, p))
            )
            warn('')
          },
          () => {
            if (active) warn('暂时没能补充建议，点此重试，也可以直接保存')
          }
        )
        .finally(() => {
          if (active) load(false)
        })
    }, 160)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [key, review?.sourceId, !!review?.preparation, disabled])
  if (!session || !familyId) return null
  const kids = roster?.children.filter((c) => c.familyId === familyId) ?? []
  const target = kids.find((c) => c.childId === data?.childId)
  const nickname = target ? personLabel(kids, kids.indexOf(target)) : ''
  function setRow(row: Suggestion, revision = data!.revision) {
    update({
      ...data!,
      revision,
      decisions: data!.decisions.map((d) => (d.actionKey === row.actionKey ? row : d))
    })
    edit(undefined)
    warn('')
  }
  async function save(always: boolean) {
    if (!data || !familyId || !editor || busy) return
    if (!editor.title.trim()) return warn('请填写建议内容')
    const row = { ...editor, title: editor.title.trim(), state: 'edited' as const }
    if (!always) return setRow(row)
    if (!target) return
    wait(true)
    try {
      await bus.call('preparation.preference', {
        familyId,
        expectedVersion: data.revision,
        operationId: newId(),
        childId: target.childId,
        scene: data.scene,
        action: row.action,
        title: row.title
      })
      if (current.current === key) setRow(row, data.revision + 1)
    } catch {
      warn('未能记住偏好，可以只改这次。')
    } finally {
      wait(false)
    }
  }
  async function apply() {
    if (!data || !copyId || !familyId || busy) return
    wait(true)
    request.current ??= {
      familyId,
      operationId: newId(),
      copyId,
      expectedVersion: data.version,
      preparation: data
    }
    try {
      const r = await bus.call('preparation.apply', request.current)
      if (r.state === 'ready') {
        refresh?.()
        setLocal(undefined)
      } else warn('还有几项待加入，点原按钮继续')
    } catch (e) {
      if ((e as { code?: string }).code === 'STALE_VERSION') {
        request.current = undefined
        setLocal(undefined)
        again((n) => n + 1)
      }
      warn('请核对最新清单后重试')
    } finally {
      wait(false)
    }
  }
  if (copyId && request.current)
    return (
      <View className="prep">
        <View className="hint">已选择的准备事项还没全部加入，已有进度保留。</View>
        {notice && <View className="problem">{notice}</View>}
        <Button className="action" disabled={!!busy} onClick={apply}>
          {busy ? '正在加入…' : '继续加入'}
        </Button>
      </View>
    )
  if (
    !data?.decisions.length &&
    !notice &&
    !review?.reviewedItems.some((r) => r.kind === 'meeting' && r.date && r.time)
  )
    return loading && !copyId ? <View className="hint">小橘子正在检查遗漏…</View> : null
  const count = data?.decisions.filter(retained).length ?? 0
  const groups = review ? activityGroups(review.title, review.reviewedItems) : []
  const main = review && preparationIndex(review.reviewedItems, groups)
  const activity = groups.find((g) => g.index === main)?.title
  return (
    <View className="prep">
      <View className="section content-title">
        {chatRevision === undefined ? '小橘子' : '小橘'}建议 · 仅我家{nickname ? ' · ' + nickname : ''}
      </View>
      <View className="hint">
        {copyId
          ? '采纳后加入活动清单，不单独分工。'
          : '随「' + (activity || review?.title || '活动') + '」一起加入，不单独分工或分享。'}
      </View>
      {kids.length > 1 && !chatChild && !request.current && (
        <PersonPicker
          title="准备给谁"
          people={kids}
          index={kids.findIndex((c) => c.childId === child)}
          empty="不指定"
          disabled={busy}
          select={(i) => {
            if (child === kids[i]?.childId) return
            select(kids[i]?.childId)
            edit(undefined)
            update(undefined)
          }}
        >
          <View className="link choice">{nickname || '哪个孩子'}</View>
        </PersonPicker>
      )}
      {data && (
        <TripPreparation
          key={familyId + '-' + data.childId}
          copyId={copyId}
          data={data}
          disabled={busy || !!editor}
          change={update}
          notice={
            review
              ? {
                  title: review.title,
                  items: review.reviewedItems.map(({ title, kind, date, time, place }) => ({
                    title,
                    kind,
                    date,
                    time,
                    place
                  }))
                }
              : undefined
          }
        />
      )}
      {data?.decisions.map((d) =>
        !retained(d) ? null : editor?.actionKey === d.actionKey ? (
          <View className="prep-edit" key={d.actionKey}>
            <Textarea
              className="prep-input"
              maxlength={80}
              autoHeight
              value={editor.title}
              aria-label="修改建议"
              onInput={(e) => edit({ ...editor, title: e.detail.value })}
            />
            <View className="line-actions">
              <Picker
                mode="date"
                value={editor.date ?? today()}
                onChange={(e) => edit({ ...editor, date: e.detail.value })}
              >
                <View className="link">{editor.date ?? '选日期'}</View>
              </Picker>
              <Picker
                mode="time"
                value={editor.time}
                onChange={(e) => edit({ ...editor, time: e.detail.value })}
              >
                <View className="link">{editor.time ?? '选时间'}</View>
              </Picker>
            </View>
            <View className="line-actions">
              <View className="link" onClick={() => edit(undefined)}>
                取消
              </View>
              <View className="link choice prep-save" onClick={() => save(false)}>
                只改这次
              </View>
            </View>
            {target &&
              session.role === 'owner' &&
              data.scene !== 'other' &&
              !['wake', 'leave', 'rain', 'coat'].includes(d.action) && (
                <View className="link choice" onClick={() => save(true)}>
                  为{nickname}记住这项偏好
                </View>
              )}
          </View>
        ) : (
          <View key={d.actionKey} className="prep-row">
            <View
              className="prep-body"
              aria-role="button"
              onClick={() => {
                if (!busy && !request.current) edit(d)
              }}
            >
              <View className="prep-title">
                {d.title} <ActionIcon name="edit" />
              </View>
              <View className="hint">
                {phaseNames[d.phase]} · {dayText(d.date) || '日期待确认'} {d.time}
              </View>
              <View className="hint">{d.reason}</View>
            </View>
            <View
              className="link danger prep-remove"
              aria-role="button"
              aria-label={'删除' + d.title}
              onClick={() => {
                if (!busy && !request.current) setRow({ ...d, state: 'removed' })
              }}
            >
              <ActionIcon name="trash" />
            </View>
          </View>
        )
      )}
      {notice && (
        <View className="inline-error" onClick={() => again((n) => n + 1)}>
          {notice}
        </View>
      )}
      {copyId && data && (
        <Button className="action" disabled={!!busy || !!editor} onClick={apply}>
          {count ? '加入选中的 ' + count + ' 件' : '忽略这些建议'}
        </Button>
      )}
    </View>
  )
}
