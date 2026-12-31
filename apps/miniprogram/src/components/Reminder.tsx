import { disclosureClass, DisclosurePanel } from './Disclosure'
import { useContext, useEffect, useRef, useState } from 'react'
import { useDidHide } from '@tarojs/taro'
import { Button, Picker, Text, View } from '@tarojs/components'
import {
  CommandError,
  taskInstant,
  type ReminderOptions,
  type Roster,
  type TaskView
} from '@orange/contracts'
import { CalendarWriter, intervals } from '../services/calendar'
import { bus, reminderLabels, writeCalendar, authorizeOnce } from '../services'
import { SessionContext } from '../services/session'
import { newId } from '../services/write'
import './Reminder.scss'

const repeats = ['不重复', '每天', '每周', '每月']
const lead = [0, 10, 30, 60]
const labels = lead.map((m) => (m ? '提前 ' + m + ' 分钟' : '开始时'))
const calendarMessages = {
  denied: '未获日历权限，未添加。',
  cancel: '已取消，未添加。',
  failed: '添加失败，请重试。',
  unsupported: '当前设备暂不支持日历。',
  busy: '正在添加',
  success: reminderLabels.added
}
const states: Record<ReminderOptions['state'], string> = {
  off: '未授权',
  cancelled: '已关闭',
  sending: '正在处理',
  scheduled: '已开启',
  denied: '已拒绝，未开启',
  missing: '暂无可用模板，未开启',
  unauthorized: '未获授权，未开启',
  unknown: '发送结果未知，不会重复发送',
  failed: '发送失败',
  accepted: '已受理，送达情况请查看微信'
}
const writer = new CalendarWriter()
const added = new Set<string>()
const advice = '如已添加到日历，改期、完成、取消或换人后，请自行修改或删除旧日程。'
function timeText(at: number) {
  return new Date(at + 28800000).toISOString().slice(0, 16).replace('T', ' ')
}
export function Reminder({ task, roster, dirty }: { task: TaskView; roster: Roster; dirty: boolean }) {
  if (task.activity && !task.activity.canRemind)
    return <View className="hint">报名并加入家庭待办后，由负责人设置提醒。{advice}</View>
  return <Controls task={task} dirty={dirty} roster={roster} />
}
type Personal = Pick<TaskView, 'version' | 'sourceFacts' | 'title' | 'done'> & { personalId: string }
export function PersonalReminder({
  personalId,
  d,
  version
}: {
  personalId: string
  d: import('@orange/contracts').PublicFields
  version: number
}) {
  return (
    <Controls
      task={{
        personalId,
        title: d.title,
        version,
        sourceFacts: { kind: 'meeting', date: d.date, time: d.time },
        done: false
      }}
      dirty={false}
    />
  )
}
function Controls({ task, dirty, roster }: { task: TaskView | Personal; dirty: boolean; roster?: Roster }) {
  const { session } = useContext(SessionContext)
  const personal = 'personalId' in task
  const target = personal ? { personalId: task.personalId } : { familyId: task.familyId, taskId: task.taskId }
  const person = personal
    ? undefined
    : roster?.caregivers.find((c) => c.caregiverId === task.responsibleCaregiverId)
  const key = JSON.stringify([session?.actorId, session?.membershipGeneration, target])
  const at = taskInstant(task)
  const can =
    !!at &&
    !task.done &&
    !dirty &&
    (personal || (session?.familyId === task.familyId && person?.memberRef === session.actorId))
  const [view, set] = useState<ReminderOptions>()
  const [expired, expire] = useState(false)
  const [failed, fail] = useState(false)
  const [attempt, retry] = useState(0)
  const [channel, open] = useState<'calendar' | 'wechat'>()
  const [repeat, choose] = useState(0)
  const [alarm, select] = useState(0)
  const [wechat, pick] = useState(0)
  const [calendarMessage, report] = useState('')
  const [message, warn] = useState('')
  const [busy, wait] = useState(false)
  const lock = useRef(false)
  const request = useRef(0)
  useDidHide(() => {
    request.current++
  })
  useEffect(
    () => () => {
      request.current++
    },
    [can, key, task.version]
  )
  useEffect(() => {
    let active = true
    set(undefined)
    fail(false)
    expire(false)
    if (!can) return
    bus.call('reminder.options', target).then(
      (v) => {
        if (active) {
          if (v.version === task.version) set(v)
          else fail(true)
        }
      },
      (e) => {
        if (active) {
          if (e instanceof CommandError && e.code === 'REMINDER_UNAVAILABLE') expire(true)
          else fail(true)
        }
      }
    )
    return () => {
      active = false
    }
  }, [can, key, task.version, attempt])
  const reason = personal
    ? ''
    : dirty
      ? '请先保存修改，再设置提醒。'
      : task.done
        ? '已完成，未发出的提醒已关闭。'
        : !person
          ? '确定负责人后，本人可以设置提醒。'
          : !person.memberRef
            ? '负责人还没加入家庭，暂时不能设置提醒。'
            : !can && person.memberRef !== session?.actorId
              ? '由负责人本人选择提醒。'
              : !at
                ? '请先确定办理日期和时间。'
                : ''
  if (reason)
    return (
      <View className="hint">
        {reason}
        {(dirty || task.done || added.has(key)) && advice}
      </View>
    )
  if (expired) return <View className="hint">办理时间已过，无法再设置提醒。</View>
  if (!view || !at)
    return failed ? (
      <View className="link" onClick={() => retry((v) => v + 1)}>
        请核对时间和分工，点此重试提醒
      </View>
    ) : null
  const local = new Date(at + 28800000)
  const [date, time] = timeText(at).split(' ')
  const rules = local.getUTCDate() > 28 ? repeats.slice(0, 3) : repeats
  const title = personal
    ? '个人活动'
    : task.title.includes('家长会')
      ? '家长会'
      : task.title.includes('游泳课')
        ? '游泳课'
        : '家庭待办'
  const on = view.state === 'scheduled'
  const showWechat = ['off', 'cancelled', 'denied', 'unauthorized', 'failed'].includes(view.state)
  async function calendar() {
    if (lock.current) return
    lock.current = true
    wait(true)
    report('')
    const seq = ++request.current
    const current = () => seq === request.current
    try {
      const result = await writer.add(
        bus,
        task,
        title,
        lead[alarm],
        intervals[repeat],
        writeCalendar,
        current
      )
      if (result === 'success') {
        added.add(key)
        open(undefined)
      }
      report(calendarMessages[result])
    } catch (e) {
      report(
        e instanceof CommandError && e.code === 'INVALID_INPUT'
          ? '提醒时间已过，请调整提前量。'
          : '未添加，请重新核对时间和负责人。'
      )
    } finally {
      lock.current = false
      wait(false)
    }
  }
  async function subscribe(current: ReminderOptions) {
    if (lock.current) return
    lock.current = true
    wait(true)
    warn('')
    const x = {
      ...target,
      expectedVersion: task.version,
      operationId: newId(),
      generation: current.generation
    }
    try {
      const latest = on
        ? await bus.call('reminder.disable', x)
        : await bus.call('reminder.enable', {
            ...x,
            authorization: await authorizeOnce(current.templateId),
            templateKey: 'once',
            fireAt: current.taskAt - lead[wechat] * 60000
          })
      set(latest)
      open(undefined)
    } catch (e) {
      if (e instanceof CommandError && e.code === 'CHECK_STATUS') {
        try {
          set(await bus.call('reminder.options', target))
          open(undefined)
        } catch {
          set(undefined)
          fail(true)
        }
      } else warn('未能更改提醒，请核对时间或重新打开待办。')
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return (
    <View className="personal-reminder">
      <View className="plan-title">我的提醒</View>
      <View className="hint">{reminderLabels.note}</View>
      <View
        className={'link calendar-toggle ' + disclosureClass(channel === 'calendar')}
        aria-role="button"
        onClick={() => !busy && open(channel === 'calendar' ? undefined : 'calendar')}
      >
        添加到手机日历
      </View>
      <DisclosurePanel open={channel === 'calendar'}>
        <View className="hint">
          {title} · {date}{' '}
          <Text className="calendar-time">
            {time}（周{'日一二三四五六'[local.getUTCDay()]}）
          </Text>
        </View>
        <Picker
          mode="selector"
          range={rules}
          value={repeat}
          disabled={busy || channel !== 'calendar'}
          onChange={(e) => choose(Number(e.detail.value))}
        >
          <View className="field">
            重复<View className="choice">{rules[repeat]}</View>
          </View>
        </Picker>
        {repeat > 0 && <View className="hint">从这天开始，一直重复。可在手机日历中结束。</View>}
        <Picker
          mode="selector"
          range={labels}
          value={alarm}
          disabled={busy || channel !== 'calendar'}
          onChange={(e) => select(Number(e.detail.value))}
        >
          <View className="field">
            提醒时间<View className="choice">{labels[alarm]}</View>
          </View>
        </Picker>
        <View className="hint">到点能否提醒取决于手机设置。{added.has(key) && '再次添加可能重复。'}</View>
        <Button className="action calendar-add" disabled={busy || channel !== 'calendar'} onClick={calendar}>
          {reminderLabels.calendar}
        </Button>
      </DisclosurePanel>
      {calendarMessage && <View className="hint calendar-result">{calendarMessage}</View>}
      <View className="hint">{advice}</View>
      <View
        className="field wechat-toggle"
        aria-role={on || showWechat ? 'button' : undefined}
        onClick={() => (on || showWechat) && !busy && open(channel === 'wechat' ? undefined : 'wechat')}
      >
        微信单次提醒
        <View className={on || showWechat ? disclosureClass(channel === 'wechat') : 'reminder-state'}>
          {states[view.state]}
        </View>
      </View>
      <DisclosurePanel open={channel === 'wechat'}>
        {on && <View className="hint">仅本次 · {timeText(view.fireAt!)}</View>}
        {showWechat && (
          <Picker
            mode="selector"
            range={labels}
            value={wechat}
            disabled={busy || channel !== 'wechat'}
            onChange={(e) => pick(Number(e.detail.value))}
          >
            <View className="field">
              提醒时间<View className="choice">{labels[wechat]}</View>
            </View>
          </Picker>
        )}
        {showWechat && (
          <View
            className="link enable-once"
            aria-role="button"
            onClick={() => channel === 'wechat' && subscribe(view)}
          >
            {reminderLabels.wechat}
          </View>
        )}
        {on && (
          <View
            className="link danger disable-once"
            aria-role="button"
            onClick={() => channel === 'wechat' && subscribe(view)}
          >
            关闭微信提醒
          </View>
        )}
        {message && <View className="problem">{message}</View>}
      </DisclosurePanel>
    </View>
  )
}
