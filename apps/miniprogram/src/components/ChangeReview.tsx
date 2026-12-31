import { appliedFact } from '@orange/contracts'
import { SelectionSheet } from './SelectionSheet'
import Taro from '@tarojs/taro'
import { useState } from 'react'
import { Button, View } from '@tarojs/components'
import type { ChangePreview, Fact, Input, Session } from '@orange/contracts'
import { bus } from '../services'
import { newId } from '../services/write'
import { sameScope } from '../services/chat/session'
function label(f?: Fact) {
  return f ? [f.title, f.date, f.time, f.place].filter(Boolean).join(' ') : '无'
}
export function ChangeReview({
  input,
  session,
  applied
}: {
  input: Input<'preparation.changePreview'>
  session: Session
  applied: (p: ChangePreview, keep: string[]) => void
}) {
  const [preview, set] = useState<ChangePreview>()
  const [matches, match] = useState<Record<string, string>>({})
  const [keep, choose] = useState<string[]>([])
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const [operation, op] = useState(newId)
  async function review() {
    if (busy) return
    wait(true)
    warn('')
    try {
      const p = await bus.call('preparation.changePreview', input)
      if (!sameScope(session, await bus.call('session.open', {}))) throw Error()
      choose(
        p.cancel
          ? []
          : p.changes.filter((d) => d.completed || d.conflict || d.moving || !d.after).map((d) => d.key)
      )
      match({})
      set(p)
      op(newId())
      if ('classRef' in input || 'cancel' in input)
        Taro.nextTick(
          () =>
            void Taro.pageScrollTo({ selector: '.change-review', duration: 220, offsetTop: -100 }).catch(
              () => {}
            )
        )
    } catch {
      warn('内容已变化，请刷新后再核对。')
    } finally {
      wait(false)
    }
  }
  async function confirm() {
    if (!preview || busy) return
    wait(true)
    warn('')
    try {
      if (!sameScope(session, await bus.call('session.open', {}))) throw Error()
      await bus.call('preparation.confirmChange', {
        familyId: input.familyId,
        copyId: input.copyId,
        reviewRef: preview.reviewRef,
        expectedVersion: preview.copyVersion,
        operationId: operation,
        decisions: preview.changes.map((d) => ({
          key: d.key,
          taskId: matches[d.key] || undefined,
          choice: keep.includes(d.key) ? 'keep' : 'apply'
        }))
      })
      applied(preview, keep)
      set(undefined)
    } catch (e) {
      if ((e as { code?: string }).code === 'CHECK_STATUS') {
        const saved = await bus
          .call('preparation.changeStatus', {
            familyId: input.familyId,
            copyId: input.copyId,
            originalOperationId: operation
          })
          .catch(() => undefined)
        if (saved?.recorded) {
          applied(preview, keep)
          set(undefined)
          return
        }
        const status =
          'classRef' in input &&
          (await bus
            .call('class.claimInfo', { familyId: input.familyId, classRef: input.classRef })
            .catch(() => undefined))
        if (status && status.state === 'current') {
          applied(preview, keep)
          set(undefined)
          return
        }
        warn('还没查到结果，可重试核对。')
      } else {
        set(undefined)
        warn('日程有变化，请重新核对。')
      }
    } finally {
      wait(false)
    }
  }
  return (
    <View className="change-review">
      {error && <View className="problem">{error}</View>}
      {!preview ? (
        <View className="link review-change" aria-role="button" onClick={review}>
          {'classRef' in input ? '有新版，查看变化' : 'cancel' in input ? '核对要停止的安排' : '仅修改我家'}
        </View>
      ) : (
        <>
          <View className="section">核对我家安排</View>
          {preview.changes.map((d) => (
            <View className="change-line" key={d.key}>
              <View>
                {label(d.before)}
                {!d.completed && ' → ' + (d.after ? label(d.after) : '停止未完成项')}
              </View>
              {d.conflict && (
                <View className="hint">
                  我家现在 · {label(d.current)}
                  {d.after && '，采用后 · ' + label(appliedFact(d))}
                </View>
              )}
              {d.handoff && <View className="problem">交接需重新确认</View>}
              {preview.cancel ? (
                <View className="hint">{d.completed ? '已完成，保留记录' : '将停止跟进并取消旧提醒'}</View>
              ) : d.completed ? (
                <View className="hint">已完成，保留记录</View>
              ) : d.moving ? (
                <SelectionSheet<string>
                  title="选择所属安排"
                  disabled={busy}
                  triggerClassName="link choice"
                  trigger={
                    matches[d.key]
                      ? '放到 ' + d.targets?.find((t) => t.taskId === matches[d.key])?.title
                      : '保留我家 · 选择对应安排'
                  }
                  onSelect={(id) => {
                    match({ ...matches, [d.key]: id })
                    op(newId())
                    choose(id ? keep.filter((k) => k !== d.key) : [...keep, d.key])
                  }}
                >
                  {(pick) => (
                    <>
                      <View className="person-item" onClick={() => pick('')}>
                        保留我家
                      </View>
                      {d.targets?.map((t, i) => (
                        <View key={t.taskId} className="person-item" onClick={() => pick(t.taskId)}>
                          {i + 1}　{t.title}
                        </View>
                      ))}
                    </>
                  )}
                </SelectionSheet>
              ) : (
                <View
                  className="link"
                  aria-role="button"
                  onClick={() => {
                    if (!busy) {
                      op(newId())
                      choose(keep.includes(d.key) ? keep.filter((k) => k !== d.key) : [...keep, d.key])
                    }
                  }}
                >
                  {keep.includes(d.key) ? '保留我家 · 点此采用更正' : '采用更正 · 点此保留原样'}
                </View>
              )}
            </View>
          ))}
          <View className="hint">时间变动后请检查提醒和手机日历。</View>
          <View className="action-pair">
            <Button className="action secondary" disabled={busy} onClick={() => set(undefined)}>
              暂不更新
            </Button>
            <Button className="action confirm-change" disabled={busy} onClick={confirm}>
              {preview.cancel ? '确认停止' : '更新我家'}
            </Button>
          </View>
        </>
      )}
    </View>
  )
}
