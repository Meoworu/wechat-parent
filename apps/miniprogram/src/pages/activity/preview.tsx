import { useRef, useState } from 'react'
import Taro, { useRouter } from '@tarojs/taro'
import { Button, View } from '@tarojs/components'
import { CommandError, type PublicFields, type ActivityPreview, type TaskView } from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { bus } from '../../services'
import { operationFor } from '../../services/write'
import { Facts, Fields, route, useRead, useWork } from './shared'
export default function Preview() {
  const { family = '', id = '' } = useRouter().params
  const input = { familyId: family, taskId: id }
  const { data, fallback } = useRead(async () => {
    const state = await bus.call('activity.status', input)
    if (state.ref) {
      await Taro.redirectTo({ url: route('index', state.ref) })
      return
    }
    const list = await bus.call('schedule.list', { familyId: family })
    const task = 'groups' in list && list.groups.flatMap((g) => g.tasks).find((t) => t.taskId === id)
    if (!task || task.done || !task.sourceFacts?.time || !task.sourceFacts.date || !task.sourceFacts.place)
      throw new CommandError('REVIEW_REQUIRED')
    return task
  })
  return (
    <Sheet title="邀请预览" headline="叫上朋友一起" note="已加入我家，退出也会保留">
      {data ? <Form task={data} /> : fallback}
    </Sheet>
  )
}
function Form({ task }: { task: TaskView }) {
  const { familyId, taskId, title, version: taskVersion } = task
  const { date, time, place } = task.sourceFacts!
  const [d, set] = useState<PublicFields>({ title, date: date!, time: time!, place: place!, hostAlias: '' })
  const [p, preview] = useState<ActivityPreview>()
  const { run, busy, error } = useWork(),
    op = useRef(operationFor())
  function submit() {
    return run(async () => {
      if (!p) {
        const input = { familyId, taskId, taskVersion, publicFields: d }
        preview(await bus.call('activity.preview', { ...input, operationId: op.current(input) }))
        return
      }
      const input = { familyId, previewRef: p.previewRef, expectedVersion: p.version },
        operationId = op.current(input)
      let ref: string | undefined
      try {
        ref = (await bus.call('activity.publish', { ...input, operationId })).ref
      } catch (e) {
        if ((e as CommandError).code !== 'CHECK_STATUS') throw e
        ref = (await bus.call('activity.status', { familyId, taskId, originalOperationId: operationId })).ref
        if (!ref) throw e
      }
      await Taro.redirectTo({ url: route('index', ref) })
    })
  }
  return (
    <View className="sheet act-block">
      <View className="hint">微信卡片</View>
      <View className="act-line">
        活动邀请 · {title}
        <View className="act-time">
          {date} {time} 集合
        </View>
      </View>
      <View className="hint">打开后可见</View>
      {p ? (
        <Facts d={p.detail} />
      ) : (
        <>
          <View>{place}</View>
          <Fields value={d} change={set} />
        </>
      )}
      <View className="hint">拿到卡片的人都能转发和回复。发布后原提醒和临时交接会失效。</View>
      {error && <View className="problem">{error}</View>}
      <Button className="action act-preview" disabled={busy} onClick={submit}>
        {p ? '确认发布' : '查看邀请'}
      </Button>
      {p && (
        <View className="link" onClick={() => preview(undefined)}>
          返回编辑
        </View>
      )}
    </View>
  )
}
