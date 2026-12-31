import { Avatar } from './Avatar'
import { View } from '@tarojs/components'
import type { TaskView } from '@orange/contracts'

export function responsibility(t: TaskView) {
  if (t.done && t.help?.state === 'done') return '已完成'
  if (t.assignmentState === 'replan') return '待重新安排'
  if (t.help?.state === 'taken') return (t.help.alias || t.caregiverLabel || '帮手') + '临时接手'
  if (t.assignmentState === 'proposed') return (t.caregiverLabel || '人选') + ' · 待确认'
  return t.caregiverLabel || '待安排'
}
export function HandoffStatus({ task: t, detail = false }: { task: TaskView; detail?: boolean }) {
  const h = t.help
  if (!h) return null
  if (t.done) return <View className="hint">本次帮忙已结束</View>
  const pending = t.assignmentState === 'replan'
  const status =
    h.state === 'waiting'
      ? '待核实'
      : h.state === 'open'
        ? '等人回应'
        : h.state === 'closed'
          ? '本次帮忙已结束'
          : ''
  return (
    <>
      {status && (
        <View className="hint">
          {detail && h.state !== 'closed' && t.responsibleCaregiverId && (
            <Avatar name={t.caregiverLabel} value={t.caregiverAvatar} size="tiny" />
          )}
          {detail && h.state !== 'closed'
            ? (t.responsibleCaregiverId ? t.caregiverLabel + '负责' : pending ? '待重新安排' : '待安排') +
              ' · '
            : ''}
          {status}
        </View>
      )}
      {h.changed && (
        <View className="problem">
          {h.state === 'closed' ? '安排有变，请核对' : '有人身份变了，请对方重新响应'}
        </View>
      )}
      {h.urgent && (
        <View className="problem">
          {pending
            ? '还没人确认，请重新安排'
            : t.responsibleCaregiverId
              ? '还没人确认，原负责人仍需安排'
              : '还没人确认，请尽快安排'}
        </View>
      )}
      {detail && h.state === 'taken' && (
        <View className="hint">只改这一次，原提醒已停止。换人前要先收回或由接手人退出。</View>
      )}
    </>
  )
}
