import { useContext, useEffect, useRef, useState } from 'react'
import { Input, Picker, View, Button } from '@tarojs/components'
import { type TaskView, type Notice, type Trip, type Travel, type PreparationDraft } from '@orange/contracts'
import { SessionContext, scopeKey } from '../services/session'
import { bus } from '../services'
import { operationFor } from '../services/write'
import { mergePreparation } from '../services/chat/preparation'
import './Preparation.scss'
type Props = {
  task?: TaskView
  copyId?: string
  notice?: Notice
  data?: PreparationDraft
  change?: (p: PreparationDraft) => void
  refresh?: () => void
  disabled?: boolean
}
const labels = { travel: '路上', buffer: '预留', ready: '起床准备' }
const timeText = (n: number) => new Date(n + 28800000).toISOString().slice(5, 16).replace('T', ' ')
export function TripPreparation({ task, copyId, notice, data, change, refresh, disabled }: Props) {
  const { session } = useContext(SessionContext)
  const [open, show] = useState(false),
    [trip, edit] = useState<Trip>(data?.trip ?? {})
  const [names, name] = useState<Record<string, string>>({})
  const [defaults, local] = useState<{ revision: number; trip?: Trip }>()
  const [answer, set] = useState<Travel>(),
    [message, warn] = useState(''),
    [busy, wait] = useState(false)
  const op = useRef(operationFor()),
    seq = useRef(0),
    lock = useRef(false)
  const scope = session && scopeKey(session)
  const revision = JSON.stringify([
    scope,
    task?.taskId,
    task?.version,
    copyId,
    notice,
    data?.childId,
    data?.decisions
  ])
  const latest = useRef(revision)
  latest.current = revision
  useEffect(() => {
    set(undefined)
    return () => {
      seq.current++
    }
  }, [revision])
  useEffect(() => {
    if (!open || !session) return
    let active = true
    void bus.call('preparation.defaults', { familyId: session.familyId }).then(
      (v) => {
        if (active) local(v)
      },
      () => {}
    )
    return () => {
      active = false
    }
  }, [open, scope])
  if (
    !session ||
    task?.done ||
    (!task && !data) ||
    (notice && !notice.items.some((i) => i.kind === 'meeting' && i.date && i.time))
  )
    return null
  const { familyId } = session
  const update = (next: Trip) => {
    seq.current++
    edit(next)
    set(undefined)
    warn('')
  }
  async function run(action: 'preview' | 'adopt' | 'save' | 'clear') {
    if (lock.current || disabled) return
    lock.current = true
    wait(true)
    warn('')
    const n = ++seq.current
    const active = () => n === seq.current && revision === latest.current
    try {
      if (action === 'preview') {
        const source = task ? { taskId: task.taskId } : copyId ? { copyId } : { notice: notice! }
        const value = await bus.call('preparation.travel', {
          familyId,
          ...source,
          trip,
          childId: data?.childId ?? task?.childId
        })
        if (active()) set(value)
      } else if (action === 'save' || action === 'clear') {
        const x = { familyId, expectedVersion: defaults!.revision, trip: action === 'clear' ? null : trip }
        await bus.call('preparation.saveDefaults', { ...x, operationId: op.current(x) })
        const next = await bus.call('preparation.defaults', { familyId })
        if (!active()) return
        local(next)
        set(undefined)
        if (data) change?.({ ...data, revision: next.revision })
        warn(action === 'clear' ? '已清除家庭默认设置。' : '已记住本地地区和时长。')
      } else if (answer) {
        if (task && answer.reviewRef) {
          const x = {
            familyId,
            taskId: task.taskId,
            expectedVersion: task.version,
            reviewRef: answer.reviewRef
          }
          await bus.call('preparation.confirmTrip', { ...x, operationId: op.current(x) })
          if (!active()) return
          refresh?.()
        } else if (data) {
          const decisions = [
            ...data.decisions.filter((d) => !['wake', 'leave', 'rain', 'coat'].includes(d.action)),
            ...answer.decisions
          ]
          change?.(
            mergePreparation(data, {
              ...data,
              trip: answer.trip,
              tripReview: answer.reviewRef,
              revision: answer.revision,
              decisions
            })
          )
        }
        set(undefined)
        show(false)
      }
    } catch {
      if (active()) warn('没能核对，请重新查看，也可以先跳过。')
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return (
    <View className="trip-box">
      <View
        aria-role="button"
        className="link trip-toggle"
        onClick={() => {
          if (!disabled && !busy) show(!open)
        }}
      >
        {open ? '收起出行准备' : '出行准备（选填）'}
      </View>
      {open && (
        <>
          <View className="hint">填分钟数，帮你算出门时间。不预留可填 0。</View>
          <View className="trip-times">
            {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
              <View className="trip-part" key={k}>
                {labels[k]}
                <Input
                  type="number"
                  className={'trip-input trip-' + k}
                  aria-label={labels[k] + '分钟'}
                  placeholder="分钟"
                  cursorSpacing={110}
                  maxlength={4}
                  value={trip.minutes?.[k]?.toString() ?? ''}
                  disabled={busy || disabled}
                  onInput={(e) =>
                    update({
                      ...trip,
                      minutes: { ...trip.minutes, [k]: e.detail.value ? Number(e.detail.value) : undefined }
                    })
                  }
                />
              </View>
            ))}
          </View>
          <View className="hint">查天气只用区县，不需要定位。</View>
          {(['area', 'origin'] as const).map((k) => (
            <Picker
              key={k}
              mode="region"
              disabled={busy || disabled}
              onChange={(e) => {
                const code = e.detail.code?.at(-1)
                if (!code || !/^\d{6}$/.test(code)) return warn('请重新选择地区。')
                name({ ...names, [code]: e.detail.value.slice(-2).join(' ') })
                update({ ...trip, [k]: code })
              }}
            >
              <View className="field">
                {k === 'area' ? '活动地区' : '出发地区'}
                <View className="choice">
                  {trip[k] ? (names[trip[k]!] ?? trip[k]) : k === 'area' ? '选地区' : '同活动地区'}
                </View>
              </View>
            </Picker>
          ))}
          <Picker
            mode="time"
            value={trip.endTime}
            disabled={busy || disabled}
            onChange={(e) => update({ ...trip, endTime: e.detail.value })}
          >
            <View className="field">
              活动结束<View className="choice">{trip.endTime ?? '选填'}</View>
            </View>
          </Picker>
          <View className="line-actions">
            {defaults?.trip && (
              <View className="link" onClick={() => update({ ...trip, ...defaults.trip })}>
                用家庭默认
              </View>
            )}
            <View className="link" onClick={() => update({})}>
              清空本次
            </View>
            {session.role === 'owner' && defaults && (
              <>
                <View className="link trip-remember" onClick={() => run('save')}>
                  记住地区和时长
                </View>
                {defaults.trip && (
                  <View className="link" onClick={() => run('clear')}>
                    清除家庭默认
                  </View>
                )}
              </>
            )}
          </View>
          <Button
            className="action secondary trip-calc"
            disabled={busy || disabled}
            onClick={() => run('preview')}
          >
            {busy ? '正在核对…' : '算算出发时间'}
          </Button>
          {message && <View className="hint">{message}</View>}
          {answer && (
            <View className="trip-result">
              {answer.decisions.map((d) => (
                <View key={d.actionKey} className="prep-row">
                  <View className="prep-body">
                    <View className="prep-title">
                      {d.date?.slice(5)} {d.time}　{d.title}
                    </View>
                    <View className="hint">{d.reason}</View>
                  </View>
                </View>
              ))}
              {answer.late ? (
                <View className="problem">准备时间已过，请现在核对。</View>
              ) : (
                !answer.decisions.some((d) => d.action === 'leave') && (
                  <View className="hint">请核对集合时间、路程和预留时长。</View>
                )
              )}
              {answer.weather === 'unavailable' && (
                <View className="hint">暂时查不到天气，临行前记得复查。</View>
              )}
              {answer.evidence.map((e) => (
                <View className="hint" key={e.area + e.precision}>
                  {names[e.area] ?? e.area} · {e.date} {e.precision === 'day' ? '日预报' : '逐小时'} ·{' '}
                  {e.source} {timeText(e.updatedAt)} 更新
                </View>
              ))}
              {answer.conflicts.map((title, i) => (
                <View className="problem" key={i}>
                  和「{title}」时间冲突，请核对负责人。
                </View>
              ))}
              {(!!answer.decisions.length || !!trip.area) && (
                <Button
                  className="action trip-adopt"
                  disabled={disabled || busy}
                  onClick={() => run('adopt')}
                >
                  {task ? '确认加入本次安排' : '放入本次建议'}
                </Button>
              )}
            </View>
          )}
        </>
      )}
    </View>
  )
}
