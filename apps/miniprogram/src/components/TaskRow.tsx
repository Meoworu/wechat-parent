import { memo } from 'react'
import { TaskChecks } from './TaskChecks'
import { Avatar } from './Avatar'
import { Checkbox, CheckboxGroup, Label, Text, View } from '@tarojs/components'
import { activityReason } from '@orange/contracts'
import type { TaskView } from '@orange/contracts'
import { HandoffStatus, responsibility } from './HandoffStatus'
import { displayTitle, timeLabels } from './time'
import './TaskRow.scss'

interface Props {
  task: TaskView
  overdue?: boolean
  status?: 'pending' | 'failed' | 'unknown'
  onToggle(taskId: string): void
  onOpen(): void
  onRetry(): void
}

export function TaskRow({ task, overdue, status, onToggle, onOpen, onRetry }: Props) {
  const inactive = activityReason(task.activity)
  const retry = status === 'failed' || status === 'unknown'
  const title = displayTitle(task)
  const assigned =
    !retry &&
    status !== 'pending' &&
    task.assignmentState !== 'replan' &&
    !(task.done && task.help?.state === 'done') &&
    (task.help?.alias || task.caregiverLabel)
  const ownerNote =
    task.assignmentState === 'proposed' ? '待确认' : task.help?.state === 'taken' ? '临时接手' : undefined
  const label = title + (task.done ? '，已完成' : '，未完成')
  return (
    <>
      <View className="task-row">
        {inactive ? (
          <View className="check-area" />
        ) : (
          <TaskToggle taskId={task.taskId} done={task.done} label={label} onToggle={onToggle} />
        )}
        <View className="task-body" onClick={onOpen}>
          <View className="task-main">
            <View className={'task-name' + (task.done ? ' done' : '')}>
              {task.childName && title.includes(task.childName) && (
                <Avatar name={task.childName} child value={task.childAvatar} size="tiny" />
              )}
              {title}
            </View>
            <View className="task-time">
              {timeLabels(task, overdue).map((line) => (
                <Text
                  className={
                    task.sourceFacts?.place && line.startsWith(task.sourceFacts.place)
                      ? 'task-place'
                      : 'time-part'
                  }
                  key={line}
                >
                  {line}
                </Text>
              ))}
            </View>
            {inactive ? <View className="problem">{inactive}</View> : <HandoffStatus task={task} />}
            {task.assignmentConflict && <View className="problem">时段有冲突，请核对</View>}
            {task.sourceFacts?.pending && task.sourceFacts.pending !== '日期' && (
              <View className="problem">{task.sourceFacts.pending}待确认</View>
            )}
          </View>
          {!retry && (
            <View className="owner">
              {assigned && (
                <Avatar
                  name={task.help?.alias ? '' : task.caregiverLabel}
                  value={task.help?.alias ? undefined : task.caregiverAvatar}
                />
              )}
              <View className="owner-text">
                {assigned ? (
                  <>
                    <View className="owner-name">{assigned}</View>
                    {ownerNote && (
                      <View className={'owner-note' + (ownerNote === '待确认' ? ' pending' : '')}>
                        {ownerNote}
                      </View>
                    )}
                  </>
                ) : status === 'pending' ? (
                  '同步中'
                ) : (
                  responsibility(task)
                )}
              </View>
            </View>
          )}
        </View>
        {retry && (
          <View className="retry" onClick={onRetry} aria-role="button">
            <View>{status === 'failed' ? '同步失败' : '结果未知'}</View>
            <View>{status === 'failed' ? '点此重试' : '点此核对'}</View>
          </View>
        )}
      </View>
      {!inactive && !!task.checklist?.length && <TaskChecks task={task} compact />}
    </>
  )
}

// 列表轮询和其他子项同步不应改写原生复选框。
const TaskToggle = memo(function TaskToggle({
  taskId,
  done,
  label,
  onToggle
}: {
  taskId: string
  done: boolean
  label: string
  onToggle: Props['onToggle']
}) {
  return (
    <CheckboxGroup className="check-area" onChange={() => onToggle(taskId)}>
      <Label className="check-target">
        <Checkbox className="native-check" checked={done} value={taskId} aria-label={label} />
        <View className={'circle' + (done ? ' checked' : '')} />
      </Label>
    </CheckboxGroup>
  )
})
