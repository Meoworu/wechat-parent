import { useRef, useState } from 'react'
import { Button, Input, View } from '@tarojs/components'
import type { Bus, Card } from '@orange/contracts'
import { newId } from '../../services/write'
export function Respond({
  bus,
  token,
  card,
  refresh
}: {
  bus: Bus
  token: string
  card: Card
  refresh: () => void
}) {
  const [alias, edit] = useState('')
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const lock = useRef(false)
  async function send(action: 'offer' | 'decline' | 'withdraw') {
    if (lock.current) return
    if (action === 'offer' && !alias.trim()) {
      warn('请先填一个方便核对的称呼')
      return
    }
    lock.current = true
    wait(true)
    warn('')
    const base = { ref: token, operationId: newId() }
    try {
      if (action === 'withdraw' && card.mine)
        await bus.call('help.withdraw', {
          ...base,
          responseId: card.mine.responseId,
          expectedVersion: card.mine.version
        })
      else await bus.call('help.respond', { ...base, willing: action === 'offer', displayAlias: alias })
    } catch {
      try {
        if (!(await bus.call('help.status', base)).recorded) warn('未能确认回应，请重新核对')
      } catch {
        warn('请联网后核对回应')
      }
    } finally {
      lock.current = false
      wait(false)
      refresh()
    }
  }
  return (
    <>
      {card.mine ? (
        <>
          <View className="section">等家人确认</View>
          <View className="match-code">我的核对编号　{card.mine.matchCode}</View>
          <View className="hint">请通过平时联系家人的方式，单独告诉对方这个编号。确认前请先别出发。</View>
          <View className="link danger withdraw" onClick={() => send('withdraw')}>
            撤回回应
          </View>
        </>
      ) : card.actions.includes('offer') ? (
        <>
          <View className="section">{card.declined ? '已婉拒，可以重新回应' : '怎么称呼你？'}</View>
          <Input
            aria-label="填写称呼"
            value={alias}
            maxlength={16}
            placeholder="填个称呼就好"
            onInput={(e) => edit(e.detail.value)}
          />
          <View className="action-pair">
            {!card.declined && (
              <Button className="action secondary decline" disabled={busy} onClick={() => send('decline')}>
                这次帮不了
              </Button>
            )}
            <Button className="action offer" disabled={busy} onClick={() => send('offer')}>
              我能帮忙
            </Button>
          </View>
        </>
      ) : (
        <View className="hint">这次不用帮忙了</View>
      )}
      {error && <View className="problem">{error}</View>}
    </>
  )
}
