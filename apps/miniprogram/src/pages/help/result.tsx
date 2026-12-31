import { useRef, useState } from 'react'
import Taro from '@tarojs/taro'
import { Button, View } from '@tarojs/components'
import { CommandError, type HelpDetail, type TaskView, type Bus, type Input } from '@orange/contracts'
import { bus } from '../../services'
import { newId } from '../../services/write'
import { originalTask } from './routes'

type Target = Input<'help.status'>
function useAction(client: Bus, target: Target, success: () => void) {
  const lock = useRef(false)
  const [busy, wait] = useState(false)
  const [unknown, check] = useState('')
  const [error, warn] = useState('')
  async function verify(id = unknown) {
    if (lock.current || !id) return
    lock.current = true
    try {
      const state = await client.call('help.status', { ...target, operationId: id })
      if (state.recorded) success()
      else warn('没有查到结果，请重新打开核对最新安排')
      check('')
    } catch {
      warn('网络未连接，请稍后再核对')
    } finally {
      lock.current = false
    }
  }
  async function submit(write: (id: string) => Promise<unknown>) {
    if (lock.current || unknown) return
    lock.current = true
    wait(true)
    warn('')
    const id = newId()
    try {
      await write(id)
      success()
    } catch (e) {
      if (e instanceof CommandError && e.code === 'CHECK_STATUS') {
        check(id)
        lock.current = false
        await verify(id)
      } else
        warn(
          e instanceof CommandError && e.code === 'OFFLINE'
            ? '没能保存，联网后请重试'
            : '安排有变，请重新打开核对'
        )
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return {
    submit,
    locked: busy || !!unknown,
    feedback: (
      <>
        {busy && !unknown && <View className="hint">正在核对…</View>}
        {unknown && (
          <View className="inline-error check-result" onClick={() => verify()}>
            正在核对，请联系对方。点此查看结果
          </View>
        )}
        {error && <View className="problem">{error}</View>}
      </>
    )
  }
}
export function FamilyActions({ task: t }: { task: TaskView }) {
  const { familyId, taskId, handoffId, help } = t
  const target = { familyId, taskId }
  const { submit, locked, feedback } = useAction(bus, target, () =>
    Taro.redirectTo({ url: originalTask(taskId) })
  )
  if (!help || !handoffId || (!help.canQuit && !help.canRevoke)) return null
  const taken = help.state === 'taken'
  const label = taken ? '收回本次帮忙' : '撤销请求'
  async function end(quit: boolean) {
    if (locked || !handoffId || !help) return
    const answer = await Taro.showModal({
      title: quit ? '无法继续帮忙？' : label + '？',
      content: taken
        ? quit
          ? '退出后家人需要重新安排，请立即联系家人。'
          : '收回后需要重新安排。对方不能再办理，请先联系对方。'
        : '卡片将失效，原安排不变。',
      confirmText: quit ? '退出帮忙' : taken ? '确认收回' : '确认撤销',
      confirmColor: '#A13828'
    })
    if (!answer.confirm) return
    const x = { familyId, requestId: handoffId, expectedVersion: help.version }
    await submit((operationId) =>
      quit
        ? bus.call('help.quit', { ...x, taskId, operationId })
        : bus.call('help.revoke', { ...x, operationId })
    )
  }
  return (
    <>
      {!locked && (
        <View className="line-actions">
          {help.canQuit && (
            <View className="link danger quit" onClick={() => end(true)}>
              无法继续
            </View>
          )}
          {help.canRevoke && (
            <View className="link danger revoke" onClick={() => end(false)}>
              {label}
            </View>
          )}
        </View>
      )}
      {feedback}
    </>
  )
}
export function HelperActions({
  client,
  token,
  detail,
  pickup,
  clear
}: {
  client: Bus
  token: string
  detail: Extract<HelpDetail, { status: 'taken' }>
  pickup: boolean
  clear: () => void
}) {
  const ref = token
  const { submit, locked, feedback } = useAction(client, { ref }, clear)
  const quit = async () => {
    const result = await Taro.showModal({
      title: '无法继续帮忙？',
      content: '退出后家人需要重新安排，请立即联系家人。',
      confirmText: '退出帮忙',
      confirmColor: '#A13828'
    })
    if (result.confirm)
      submit((operationId) => client.call('help.quit', { ref, operationId, expectedVersion: detail.version }))
  }
  return (
    <>
      {feedback}
      <View className="action-pair">
        {!locked && (
          <Button className="action danger quit" onClick={quit}>
            无法继续
          </Button>
        )}
        <Button
          className="action complete"
          disabled={locked}
          onClick={() =>
            submit((operationId) =>
              client.call('help.complete', { ref, operationId, expectedVersion: detail.grantVersion })
            )
          }
        >
          {pickup ? '已接到' : '回报完成'}
        </Button>
      </View>
    </>
  )
}
