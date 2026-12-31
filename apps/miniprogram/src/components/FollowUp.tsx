import { useContext, useState, useRef } from 'react'
import { Input, Picker, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import type { TaskView, Patch } from '@orange/contracts'
import { useFollow } from '../services/agent'
import { SessionContext } from '../services/session'
import { operationFor } from '../services/write'
import { bus, today } from '../services'
import { ChangeReview } from './ChangeReview'
import './Preparation.scss'

export function FollowUp({
  task,
  refresh,
  detail = false,
  disabled = false
}: {
  task: TaskView
  refresh: () => void
  detail?: boolean
  disabled?: boolean
}) {
  const { session } = useContext(SessionContext)
  const { result, retry, failed } = useFollow(task, detail)
  const [editing, edit] = useState(false),
    [cancel, stop] = useState(false)
  const [busy, wait] = useState(false),
    lock = useRef(false),
    op = useRef(operationFor())
  const [message, warn] = useState('')
  const f = task.sourceFacts!
  const [date, day] = useState(f.date),
    [time, at] = useState(f.time),
    [place, where] = useState(f.place ?? '')
  if (!task.copyId || !session || session.familyId !== task.familyId) return null
  const scope = { familyId: session.familyId, copyId: task.copyId }
  const itemId = result?.targets.find((t) => t.taskId === task.taskId)?.itemId
  const patches: Patch[] = []
  if (itemId) {
    if (date && date !== f.date) patches.push({ itemId, field: 'date', after: date })
    if (time && time !== f.time) patches.push({ itemId, field: 'time', after: time })
    if (place.trim() && place.trim() !== f.place)
      patches.push({ itemId, field: 'place', after: place.trim() })
  }
  async function resolve(actionKey: string, choice: 'apply' | 'ignore') {
    if (!result?.digest || disabled || lock.current) return
    lock.current = true
    wait(true)
    warn('')
    const x = { ...scope, expectedVersion: result.revision, actionKey, digest: result.digest, choice }
    try {
      await bus.call('preparation.resolve', { ...x, operationId: op.current(x) })
      refresh()
      retry()
    } catch {
      warn('请重新核对这次安排。')
      retry()
    } finally {
      wait(false)
      lock.current = false
    }
  }
  const needs = result?.gaps.find((r) => r.taskId === task.taskId)?.needs ?? []
  const gap = needs.includes('confirm')
    ? '请确认接送或分工'
    : needs.includes('assign')
      ? '还没安排负责人'
      : needs.includes('conflict')
        ? '出发时间有冲突'
        : ''
  const visible = result?.state === 'failed' || !!result?.pending.length || !!gap
  if (!visible && !detail) return null
  return (
    <View className="trip-box follow-up">
      {gap && <View className="hint">{gap}</View>}
      {failed && detail && (
        <View className="link" onClick={retry}>
          暂时没能核对，点此重试
        </View>
      )}
      {result?.state === 'failed' && (
        <View className="link" onClick={retry}>
          请临行前再看天气 · 重试
        </View>
      )}
      {result?.pending.map((d) => (
        <View className="prep-row" key={d.actionKey}>
          <View className="prep-body">
            <View className="prep-title">{d.title}</View>
            <View className="hint">{d.reason}</View>
          </View>
          <View className="link accept-follow" onClick={() => resolve(d.actionKey, 'apply')}>
            {busy ? '核对中' : '加入'}
          </View>
          <View className="link ignore-follow" onClick={() => resolve(d.actionKey, 'ignore')}>
            忽略
          </View>
        </View>
      ))}
      {message && <View className="problem">{message}</View>}
      {detail && itemId && !disabled && (
        <>
          <View className="link edit-follow" onClick={() => edit(!editing)}>
            {editing ? '收起更正' : '更正集合安排'}
          </View>
          {editing && (
            <>
              <View className="hint">只更新我家，原通知和分享卡不变。</View>
              {!cancel && (
                <>
                  <Picker mode="date" value={date ?? today()} onChange={(e) => day(e.detail.value)}>
                    <View className="field">
                      集合日期<View className="choice">{date || '请选择'}</View>
                    </View>
                  </Picker>
                  <Picker mode="time" value={time} onChange={(e) => at(e.detail.value)}>
                    <View className="field">
                      集合时间<View className="choice">{time || '请选择'}</View>
                    </View>
                  </Picker>
                  <Input
                    className="trip-input follow-place"
                    value={place}
                    cursorSpacing={115}
                    placeholder="集合地点"
                    maxlength={80}
                    onInput={(e) => where(e.detail.value)}
                  />
                </>
              )}
              <View className="link cancel-follow" onClick={() => stop(!cancel)}>
                {cancel ? '返回更正' : '活动取消了'}
              </View>
              {(cancel || patches.length > 0) && (
                <ChangeReview
                  key={JSON.stringify([patches, cancel])}
                  session={session}
                  input={cancel ? { ...scope, cancel: true } : { ...scope, patches }}
                  applied={() => {
                    edit(false)
                    if (cancel) void Taro.reLaunch({ url: '/pages/home/index' })
                    else refresh()
                  }}
                />
              )}
            </>
          )}
        </>
      )}
    </View>
  )
}
