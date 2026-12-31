import { FollowUp } from '../../components/FollowUp'
import { TripPreparation } from '../../components/TripPreparation'
import { ActionIcon } from '../../components/ActionIcon'
import { TaskChecks } from '../../components/TaskChecks'
import { Reminder } from '../../components/Reminder'
import { ChangeScope } from '../../components/ChangeScope'
import { newId } from '../../services/write'
import { Assignment } from '../../components/Assignment'
import { usePreview } from '../../services/agent'
import { screenFont } from '../../styles/font'
import { PageHeader, goBack } from '../../components/PageHeader'
import { useContext, useEffect, useRef, useState } from 'react'
import Taro, { useRouter, useDidShow, useDidHide } from '@tarojs/taro'
import { Button, Picker, Textarea, View } from '@tarojs/components'
import {
  activityReason,
  CommandError,
  type Roster,
  type ScheduleTime,
  type TaskView
} from '@orange/contracts'
import { homeTime, teacherTime } from '../../components/time'
import { SessionContext } from '../../services/session'
import { bus } from '../../services'
import { type People } from '../../components/TaskPeople'
import { Draft } from './draft'
import './index.scss'

export default function TaskPage() {
  const { session, error, reload } = useContext(SessionContext)
  const { id, another, child } = useRouter().params
  const visible = useRef(true)
  const [roster, setRoster] = useState<Roster>()
  const [draft, setDraft] = useState<Draft>()
  const [failed, setFailed] = useState(false)
  const [request, retry] = useState(0)
  useDidShow(() => {
    visible.current = true
    if (id && draft && !draft.unknown) retry((v) => v + 1)
  })
  useDidHide(() => {
    visible.current = false
  })
  // 只核实访问权，避免刷新时覆盖尚未保存的编辑。
  useEffect(() => {
    if (!draft || !session) return
    let active = true
    const verify = () => {
      if (!visible.current) return
      draft.checkAccess(session).catch((error) => {
        if (active && error instanceof CommandError && error.code === 'FORBIDDEN') {
          setDraft(undefined)
          setRoster(undefined)
          setFailed(true)
        }
      })
    }
    verify()
    const timer = setInterval(verify, 3000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [draft, session])
  useEffect(() => {
    if (!draft?.task?.handoffId) return
    const timer = setInterval(() => {
      if (visible.current && !draft.unknown) retry((v) => v + 1)
    }, 4000)
    return () => clearInterval(timer)
  }, [draft])
  useEffect(() => {
    if (!session) return
    let active = true
    setFailed(false)
    Promise.all([
      bus.call('schedule.list', { familyId: session.familyId }),
      bus.call('family.roster', { familyId: session.familyId })
    ]).then(
      ([result, people]) => {
        if (!active || !('groups' in result)) return
        const target = id || another
        const task = target
          ? result.groups.flatMap((g) => g.tasks).find((t) => t.taskId === target)
          : undefined
        if (target && !task) {
          setFailed(true)
          return
        }
        setRoster(people)
        setDraft(
          new Draft(
            bus,
            session.familyId,
            result.scope.today,
            id ? task : undefined,
            another ? task?.copyId : undefined,
            another ? task : undefined
          )
        )
      },
      () => {
        if (active) setFailed(true)
      }
    )
    return () => {
      active = false
    }
  }, [session, id, another, request])
  return (
    <View className="screen detail" style={screenFont()}>
      <PageHeader title={id ? '待办详情' : '加一件'} back />
      {error || failed ? (
        <View className="inline-error" onClick={() => (error ? reload() : retry(request + 1))}>
          待办暂时无法打开，点此重试
        </View>
      ) : (
        draft &&
        session &&
        draft.familyId === session.familyId &&
        roster && (
          <Editor
            refresh={() => retry((n) => n + 1)}
            key={JSON.stringify([
              session.actorId,
              session.familyId,
              session.membershipGeneration,
              draft.task?.taskId,
              draft.task?.version,
              draft.task?.doneVersion
            ])}
            draft={draft}
            roster={roster}
            child={child}
          />
        )
      )}
    </View>
  )
}

function Editor({
  draft,
  roster,
  child,
  refresh
}: {
  refresh: () => void
  draft: Draft
  roster: Roster
  child?: string
}) {
  const [people, setPeople] = useState<People>({
    childId: draft.task?.childId ?? child,
    caregiverId: draft.task?.responsibleCaregiverId ?? draft.task?.plannedCaregiverId
  })
  const { task, today } = draft
  const [title, setTitle] = useState(task?.title ?? draft.template?.title ?? '')
  const [plan, setPlan] = useState<ScheduleTime | undefined>(draft.plan)
  const [error, setError] = useState('')
  const [waiting, setWaiting] = useState(false)
  const busy = useRef(false)
  const inactive = activityReason(task?.activity)
  const locked = waiting || draft.unknown || !!inactive
  const facts = task?.sourceFacts
  const preview = usePreview(
    draft.familyId,
    { title, childId: people.childId, homeSchedule: plan, pending: !!facts?.pending },
    title === task?.title &&
      JSON.stringify(plan) === JSON.stringify(draft.plan) &&
      people.childId === task.childId
      ? task.taskId
      : undefined
  )
  const [selected, setSelected] = useState('')
  const preferred = roster.caregivers.find((p) => p.caregiverId === people.caregiverId)
  const childName = roster.children.find((c) => c.childId === preview?.scope?.childId)?.nickname
  const option = JSON.stringify([people.caregiverId, preview?.scope, title, plan])
  const always = selected === option
  const date = plan?.date ?? facts?.date ?? today
  const time = plan && homeTime(plan)

  async function submit() {
    if (busy.current) return
    busy.current = true
    setWaiting(true)
    try {
      const saved = await draft.submit(
        title,
        plan,
        preferred && preview?.plannedCaregiverId && preferred.caregiverId !== preview.plannedCaregiverId
          ? { ...people, intent: 'once' }
          : people
      )
      if (always && preview?.scope && preferred) {
        try {
          await bus.call('policy.set', {
            familyId: draft.familyId,
            operationId: newId(),
            expectedVersion: saved.viewRevision,
            scope: preview.scope,
            mode: 'suggest',
            caregiverId: preferred.caregiverId
          })
        } catch {
          await Taro.showModal({
            title: '待办已保存',
            content: '优先人选未确认，请到我的家庭核对分工设置。',
            showCancel: false
          })
        }
      }
    } catch (e) {
      busy.current = false
      setWaiting(false)
      const code = e instanceof CommandError ? e.code : undefined
      setError(
        code === 'INVALID_INPUT'
          ? '请填写待办事项'
          : code === 'STALE_VERSION'
            ? '这件事有更新，请返回首页重新核对'
            : draft.unknown
              ? '保存结果未知，请点下方核对'
              : '没保存成功，请再试一次'
      )
      return
    }
    goBack()
  }
  return (
    <View className="editor">
      <Textarea
        className="entry"
        placeholder="要做什么？"
        autoHeight
        maxlength={-1}
        value={title}
        disabled={locked}
        aria-label="待办事项"
        onInput={(event) => {
          setTitle(event.detail.value)
          setError('')
        }}
      />
      {facts && (
        <View className="teacher">
          <View>
            {task?.activity
              ? '活动集合'
              : facts.privateNote
                ? '仅我家可见'
                : facts.kind === 'deadline'
                  ? '老师要求'
                  : facts.kind === 'meeting'
                    ? '老师通知集合'
                    : '老师通知'}
          </View>
          {facts.pending && <View className="problem">{facts.pending}待确认</View>}
          <View className="teacher-facts">
            {facts.date || (!facts.pending && '日期待确认')}
            {facts.time && <View className="time-part">{teacherTime(facts)}</View>}
            {facts.place && <View>{facts.place}</View>}
          </View>
        </View>
      )}
      {inactive && <View className="problem">{inactive}。如已添加手机日历，请自行修改或删除。</View>}
      {task?.activity?.state === 'outdated' && (
        <View className="hint">
          新安排 · {task.activity.title} {task.activity.date} {task.activity.time} {task.activity.place}
        </View>
      )}
      {task?.activity && (
        <View className="link" onClick={() => Taro.navigateTo({ url: '/pages/activity/mine' })}>
          我的活动
        </View>
      )}
      {!inactive && task && !!task.checklist?.length && <TaskChecks task={task} />}
      <View className="plan-title">我家安排</View>
      <Picker
        mode="date"
        value={date}
        disabled={locked}
        onChange={({ detail }) => setPlan({ ...(plan ?? { precision: 'day' }), date: detail.value })}
      >
        <View className="field">
          日期<View className="choice">{!plan ? '未设置' : date === today ? '今天' : date}</View>
        </View>
      </Picker>
      <Picker
        mode="time"
        disabled={locked}
        value={plan?.precision === 'minute' ? plan.time : undefined}
        onChange={({ detail }) => setPlan({ date, precision: 'minute', time: detail.value })}
      >
        <View className="field">
          准备时间<View className="choice">{time || '选填'}</View>
        </View>
      </Picker>
      {plan && (time || facts) && !locked && (
        <View className="clear-plan" onClick={() => setPlan(facts ? undefined : { date, precision: 'day' })}>
          {facts ? '清除我家安排' : '清除时间'}
        </View>
      )}
      <View>
        {!inactive && (
          <Assignment
            task={task}
            roster={roster}
            value={people}
            change={setPeople}
            preview={preview}
            locked={locked}
            dirty={
              title !== task?.title ||
              JSON.stringify(plan) !== JSON.stringify(draft.plan) ||
              people.childId !== task?.childId
            }
          />
        )}
        {!locked &&
          !task?.requiresHandoff &&
          preferred &&
          people.caregiverId !== (task?.responsibleCaregiverId ?? task?.plannedCaregiverId) &&
          (preview?.canManage && preview.scope && childName ? (
            <ChangeScope
              scope={preview.scope}
              name={preferred.label}
              avatar={preferred.avatar}
              child={childName}
              always={always}
              change={(value) => setSelected(value ? option : '')}
            />
          ) : (
            task && <View className="hint">只改这次</View>
          ))}
      </View>
      {!inactive && task && facts?.kind === 'meeting' && facts.time && facts.date && (
        <TripPreparation
          task={task}
          refresh={refresh}
          disabled={
            locked ||
            title !== task.title ||
            JSON.stringify(plan) !== JSON.stringify(draft.plan) ||
            people.childId !== task.childId ||
            people.caregiverId !== (task.responsibleCaregiverId ?? task.plannedCaregiverId)
          }
        />
      )}
      {!inactive && task?.copyId && !task.activity && !task.done && facts?.kind === 'meeting' && (
        <FollowUp
          task={task}
          detail
          refresh={refresh}
          disabled={
            locked ||
            title !== task.title ||
            JSON.stringify(plan) !== JSON.stringify(draft.plan) ||
            people.childId !== task.childId ||
            people.caregiverId !== (task.responsibleCaregiverId ?? task.plannedCaregiverId)
          }
        />
      )}
      {!inactive && task && (
        <Reminder
          task={task}
          roster={roster}
          dirty={
            locked ||
            title !== task.title ||
            JSON.stringify(plan) !== JSON.stringify(draft.plan) ||
            people.childId !== task.childId ||
            people.caregiverId !== (task.responsibleCaregiverId ?? task.plannedCaregiverId)
          }
        />
      )}
      {task && roster.children.length > 1 && !locked && (
        <View
          className="link"
          onClick={() => Taro.redirectTo({ url: '/pages/task/index?another=' + task.taskId })}
        >
          <ActionIcon name="add" />
          给另一个孩子加一件
        </View>
      )}
      {task?.reviewSourceId && (
        <View
          className="link info-link"
          aria-role="button"
          onClick={() => Taro.navigateTo({ url: '/pages/review/index?source=' + task.reviewSourceId })}
        >
          核对原清单与预览分享
        </View>
      )}
      {error && <View className="inline-error">{error}</View>}
      {!inactive && (
        <View className="dock">
          <Button className="action" disabled={waiting} onClick={submit}>
            {waiting ? '保存中' : draft.unknown ? '核对保存结果' : '保存'}
          </Button>
        </View>
      )}
    </View>
  )
}
