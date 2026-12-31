import { Avatar } from '../../components/Avatar'
import { useRef, useState } from 'react'
import { View, Button } from '@tarojs/components'
import { type TaskRef, type HelpReview, CommandError } from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { goBack } from '../../components/PageHeader'
import { bus } from '../../services'
import { newId } from '../../services/write'
import { useLive } from './live'

export function ReviewPage({ target, requestId }: { target: TaskRef; requestId: string }) {
  const { value, error, refresh, retry } = useLive(() => bus.call('help.review', { ...target, requestId }))
  const [verified, choose] = useState('')
  const [notice, warn] = useState('')
  const [busy, wait] = useState(false)
  const lock = useRef(false)
  const [unknown, check] = useState('')
  async function status(id: string) {
    try {
      const state = await bus.call('help.status', { ...target, operationId: id })
      if (state.recorded) {
        goBack()
        return
      }
      check('')
      warn('还没有确认，请重新核实')
      refresh()
    } catch {
      check(id)
    }
  }
  async function decide(row: HelpReview['offers'][number], accept: boolean) {
    if (lock.current || unknown || !value) return
    lock.current = true
    wait(true)
    warn('')
    const input = {
      familyId: target.familyId,
      requestId,
      responseId: row.responseId,
      expectedVersion: value.version,
      detailsVersion: value.detailsVersion,
      responseVersion: row.version,
      operationId: newId()
    }
    try {
      if (accept) {
        if (verified !== row.responseId + ':' + row.version) return
        await bus.call('help.confirm', { ...input, verified: true, matchCode: row.matchCode })
        goBack()
      } else await bus.call('help.reject', input)
    } catch (e) {
      if (e instanceof CommandError && e.code === 'CHECK_STATUS') {
        check(input.operationId)
        await status(input.operationId)
        return
      }
      warn(
        e instanceof CommandError && e.code === 'ALREADY_TAKEN'
          ? '已有接手人，请返回查看'
          : '回应有变，请重新核实'
      )
    } finally {
      choose('')
      lock.current = false
      wait(false)
      refresh()
    }
  }
  return (
    <Sheet title="核实接手人">
      <View className="sheet help-form">
        <View className="section">请先联系本人</View>
        <View className="hint">
          用平时的联系方式，请对方说出核对编号。称呼可能相同，别只看名字。确认后由对方负责，原提醒停止。
        </View>
        {unknown ? (
          <View className="inline-error check" onClick={() => status(unknown)}>
            正在核对，请联系对方。点此查看结果
          </View>
        ) : (
          <>
            {error && (
              <View className="inline-error" onClick={retry}>
                {error}
              </View>
            )}
            {value?.changed && <View className="problem">有人身份变了，请对方重新响应</View>}
            {value && !value.offers.length && <View className="hint">还没有人回应，原安排不变</View>}
            {value?.offers.map((row) => {
              const key = row.responseId + ':' + row.version
              return (
                <View key={key} className="help-summary">
                  <View className="help-kind">
                    <Avatar value={row.avatar} />
                    {row.displayAlias}
                  </View>
                  <View className="match-code">核对编号　{row.matchCode}</View>
                  <View className="line-actions">
                    <View className="link verify" onClick={() => choose(verified === key ? '' : key)}>
                      {verified === key ? '已核实本人和编号 ✓' : '我已向本人核对编号'}
                    </View>
                    <View className="link danger reject" onClick={() => decide(row, false)}>
                      拒绝
                    </View>
                  </View>
                  {verified === key && (
                    <Button className="action accept" disabled={busy} onClick={() => decide(row, true)}>
                      确认接手人
                    </Button>
                  )}
                </View>
              )
            })}
            {notice && <View className="problem">{notice}</View>}
          </>
        )}
      </View>
    </Sheet>
  )
}
