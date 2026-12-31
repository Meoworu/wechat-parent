import { useContext } from 'react'
import { SessionContext } from '../../services/session'
import { View } from '@tarojs/components'
import { transport, type Bus, type Card } from '@orange/contracts'
import { HelperActions } from './result'
import { useLive } from './live'
import { when } from './summary'
import { openOriginal } from '../../services'
export function Detail({
  bus,
  token,
  card,
  notify
}: {
  notify: (s: string) => void
  bus: Bus
  token: string
  card: Card
}) {
  const { reload } = useContext(SessionContext)
  const { value, error, retry, clear } = useLive(
    () => bus.call('help.detail', { ref: token }),
    (v) => (v.status === 'taken' ? v.remainingMs : undefined)
  )
  if (error)
    return (
      <View className="inline-error" onClick={retry}>
        {error}
      </View>
    )
  if (!value) return <View className="hint">正在核对…</View>
  if (value.status === 'member')
    return (
      <View className="link info-link" onClick={() => openOriginal(value, reload, bus)}>
        查看原待办
      </View>
    )
  return (
    <>
      <View className="section">已由你临时接手</View>
      <View className="help-summary">{value.instruction || '没有补充说明，请直接和家人核对。'}</View>
      <View className="hint">
        仅限这一次，{when(value.accessUntil)} 前可办理。{transport(card.kind) && '请按学校要求核验接送人。'}
      </View>
      <HelperActions
        client={bus}
        token={token}
        detail={value}
        pickup={card.kind === 'pickup'}
        clear={() => {
          clear()
          notify('本次帮忙已结束，家人可在待办查看结果。')
        }}
      />
    </>
  )
}
