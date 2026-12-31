import { ActionIcon } from './ActionIcon'
import { useContext, useRef, useState } from 'react'
import { View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import type { PreviewDecision, Roster, TaskView } from '@orange/contracts'
import { HandoffStatus } from './HandoffStatus'
import { FamilyActions } from '../pages/help/result'
import { AgentHint } from './AgentHint'
import { TaskPeople, type People } from './TaskPeople'
import { SessionContext } from '../services/session'
import { familyPath, helpPath } from '../pages/help/routes'
import { bus, lastCard, simulate, helpLabels } from '../services'
import { newId, save } from '../services/write'
import { goBack } from './PageHeader'

export function Assignment({
  task,
  roster,
  value,
  change,
  preview,
  locked,
  dirty
}: {
  task?: TaskView
  roster: Roster
  value: People
  change: (value: People) => void
  preview?: PreviewDecision
  locked: boolean
  dirty: boolean
}) {
  const { session } = useContext(SessionContext)
  const [message, warn] = useState('')
  const [busy, wait] = useState(false)
  const sending = useRef(false)
  const member = roster.caregivers.find((c) => c.caregiverId === value.caregiverId)
  const current = task?.responsibleCaregiverId ?? task?.plannedCaregiverId
  const same = task && current === value.caregiverId
  const pending = same && task.assignmentState === 'proposed'
  const self = member?.memberRef === session?.actorId
  async function act(confirm: boolean) {
    if (!task || !member || locked || dirty || sending.current) return
    sending.current = true
    wait(true)
    try {
      const x = {
        familyId: task.familyId,
        operationId: newId(),
        taskId: task.taskId,
        expectedVersion: task.version
      }
      if (confirm) {
        if (
          !self &&
          !(
            await Taro.showModal({
              title: '已向' + member.label + '确认？',
              content: '请确保对方已答应这次接送。不会发送通知。',
              confirmText: '已确认'
            })
          ).confirm
        )
          return
        await save(bus, 'assignment.confirm', { ...x, caregiverId: member.caregiverId, offline: !self })
      } else await save(bus, 'assignment.undo', x)
      goBack()
    } catch {
      warn('请重新打开待办，核对最新分工')
    } finally {
      sending.current = false
      wait(false)
    }
  }
  return (
    <>
      <TaskPeople
        task={task}
        freeze={locked || busy}
        roster={roster}
        value={value}
        change={change}
        locked={locked || busy || !!task?.requiresHandoff}
      />
      {(task?.assignmentConflict || (preview?.reason === 'UNAVAILABLE' && same)) && (
        <View className="problem">该时段不合适，请核对安排</View>
      )}
      {task?.requiresHandoff ? (
        <>
          {!task.help && !task.done && (
            <View className="hint">
              {task.assignmentState === 'replan' ? '待重新安排' : '已确认接送，换人需双方确认'}
            </View>
          )}
        </>
      ) : (
        <>
          {same && task.assignmentSource === 'automatic' && <View className="hint">按我家设置 · 可修改</View>}
          {pending && (
            <View className="problem">
              还没人确认 · {member?.memberRef && !self ? '请本人接手' : '待确认'}
            </View>
          )}
          {!locked && !dirty && !busy && same && member && (
            <View className="line-actions">
              {pending && (self || !member.memberRef) && (
                <View className="link confirm-ride" aria-role="button" onClick={() => act(true)}>
                  {self ? '我确认接手' : '已在线下确认'}
                </View>
              )}
              <View className="link danger undo-assignment" aria-role="button" onClick={() => act(false)}>
                撤销分工
              </View>
            </View>
          )}
          {!locked && value.caregiverId === undefined && preview && preview.decision !== 'keep' && (
            <>
              <AgentHint value={preview} choose={(caregiverId) => change({ ...value, caregiverId })} />
              {!task && (preview.decision === 'assign' || preview.decision === 'propose') && (
                <View className="line-actions hint">
                  保存时自动填入{preview.decision === 'propose' ? '，接送待确认' : ''}
                  <View
                    className="link"
                    aria-role="button"
                    onClick={() => change({ ...value, caregiverId: null })}
                  >
                    这次留空
                  </View>
                </View>
              )}
            </>
          )}
          {member && !same && preview?.requiresHandoverConfirmation && (
            <View className="hint">保存为计划人选，接送还需确认。</View>
          )}
        </>
      )}
      {task && <HandoffStatus task={task} detail />}
      {task?.handoffId && dirty && (
        <View className="problem">
          保存修改后，旧卡立即失效。{task.help?.state === 'taken' ? '需要重新安排。' : '原分工不变。'}
        </View>
      )}
      {task && !locked && !busy && (
        <>
          {task.done ? (
            <View className="hint">已完成，不能再请人帮忙</View>
          ) : dirty || !same ? (
            <View className="hint">保存修改后，可以请人帮忙</View>
          ) : (
            (!task.handoffId || task.help?.canResend) && (
              <View
                className="link ask-help"
                aria-role="button"
                onClick={() => Taro.navigateTo({ url: familyPath('preview', task.familyId, task.taskId) })}
              >
                <ActionIcon name="share" />
                {task.handoffId
                  ? '重新分享'
                  : task.assignmentState === 'replan'
                    ? '请人帮忙 · 另发新卡'
                    : '请人帮忙'}
              </View>
            )
          )}
          {task.help?.canReview && (
            <View
              className="link choice review-help"
              onClick={() =>
                Taro.navigateTo({
                  url: familyPath('review', task.familyId, task.taskId) + '&request=' + task.handoffId
                })
              }
            >
              核实接手人
            </View>
          )}
          {task.handoffId && <FamilyActions task={task} />}
          {task.handoffId && lastCard(task) && (
            <View
              className="link info-link mock-open"
              onClick={() => {
                const ref = lastCard(task)!
                simulate.start(ref)
                Taro.navigateTo({ url: helpPath(ref) }).catch(() => simulate.consume(ref))
              }}
            >
              {helpLabels.open}
            </View>
          )}
        </>
      )}
      {message && <View className="problem">{message}</View>}
    </>
  )
}
