import { View } from '@tarojs/components'

type Action = 'upload' | 'share' | 'edit' | 'invite' | 'image' | 'add' | 'trash'

// 外层操作提供点击区和可读名称。
export function ActionIcon({ name }: { name: Action }) {
  return <View className={'action-icon icon-' + name} aria-hidden />
}
