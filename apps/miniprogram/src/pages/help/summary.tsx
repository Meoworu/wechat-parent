import { View, Text } from '@tarojs/components'
import type { Summary } from '@orange/contracts'
export const kindLabel = {
  pickup: '接孩子',
  dropoff: '送孩子',
  transport: '接送孩子',
  other: '办一件事',
  clothing: '检查衣着',
  homework: '检查作业',
  items: '准备物品',
  receipt: '处理回执'
}
export function when(s: string) {
  return s.slice(5, 10).replace('-', '月') + '日 ' + s.slice(11, 16)
}
export function SummaryCard({ data }: { data: Summary }) {
  return (
    <View className="help-summary">
      <View className="help-kind">需要帮忙{kindLabel[data.kind]}</View>
      <View className="help-date">
        <Text className="time-part">{when(data.taskAt)}</Text>
      </View>
      <View className="hint">
        请在 <Text className="time-part">{when(data.respondUntil)}</Text> 前回应
      </View>
      <View className="hint">
        办理至 <Text className="time-part">{when(data.accessUntil)}</Text>
      </View>
    </View>
  )
}
