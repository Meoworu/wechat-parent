import { transport } from '@orange/contracts'
import { View, Picker } from '@tarojs/components'
import { useState } from 'react'
import { Sheet } from '../../components/Sheet'
import { simulate, recipients, receive, helpLabels } from '../../services'
import { Respond } from './respond'
import { Detail } from './detail'
import { useLive } from './live'
import { SummaryCard } from './summary'
export function Open({ token }: { token: string }) {
  const [labels] = useState(() => (simulate.consume(token) ? recipients() : []))
  const [index, select] = useState(labels.length ? 0 : -1)
  return (
    <Sheet title="单次帮忙" headline="帮个忙" note="只帮这一次，不会加入对方家庭">
      <View className="sheet help-form">
        {labels.length > 0 && (
          <Picker range={labels} value={index} onChange={(e) => select(Number(e.detail.value))}>
            <View className="select-line">
              {helpLabels.role}
              <View className="choice">{labels[index]}</View>
            </View>
          </Picker>
        )}
        <Receiver key={index} token={token} index={index} />
      </View>
    </Sheet>
  )
}
function Receiver({ token, index }: { token: string; index: number }) {
  const [message, notify] = useState('')
  const bus = receive(index)
  const { value: card, error, retry, refresh } = useLive(() => bus.call('help.open', { ref: token }))
  if (message) return <View className="section content-title">{message}</View>
  if (error)
    return (
      <View className="inline-error" onClick={retry}>
        {error}，点此重试
      </View>
    )
  if (!card) return <View className="hint">正在核对…</View>
  const taken = card.actions.includes('detail')
  return (
    <>
      <SummaryCard data={card} />
      {taken ? (
        <Detail notify={notify} bus={bus} token={token} card={card} />
      ) : (
        <>
          <View className="hint">
            家人确认前，原安排不变。{transport(card.kind) && '接送仍需按学校要求核验。'}
          </View>
          <Respond bus={bus} token={token} card={card} refresh={refresh} />
        </>
      )}
    </>
  )
}
