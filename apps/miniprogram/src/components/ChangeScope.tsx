import { Avatar } from './Avatar'
import { View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { describeRange } from '../services/agent'
import type { Range } from '@orange/contracts'

export function ChangeScope({
  scope,
  name,
  avatar,
  child,
  always,
  change
}: {
  scope: Range
  name: string
  avatar?: string
  child: string
  always: boolean
  change: (value: boolean) => void
}) {
  return (
    <View>
      <View className="line-actions">
        <View className="hint">
          {always && <Avatar name={name} value={avatar} size="tiny" />}
          {always ? '以后优先' + name : '只改这次'}
        </View>
        <View
          className="link change-scope"
          aria-role="button"
          onClick={async () => {
            if (always) return change(false)
            const result = await Taro.showModal({
              title: '以后都这样？',
              content:
                child +
                ' · ' +
                describeRange(scope) +
                '，以后优先建议' +
                name +
                '。保存时替换这条规则，停用该范围的自动填写。其他待办不变。',
              confirmText: '设为优先'
            })
            if (result.confirm) change(true)
          }}
        >
          {always ? '改回只改这次' : '以后都这样'}
        </View>
      </View>
    </View>
  )
}
