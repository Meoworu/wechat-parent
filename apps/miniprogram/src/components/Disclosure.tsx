import { View } from '@tarojs/components'
import type { PropsWithChildren } from 'react'

export function disclosureClass(open: boolean) {
  return open ? 'choice disclosure expanded' : 'choice disclosure'
}

export function DisclosurePanel({ open, children }: PropsWithChildren<{ open: boolean }>) {
  return (
    <View className={open ? 'disclosure-panel expanded' : 'disclosure-panel'}>
      <View className="disclosure-content">{children}</View>
    </View>
  )
}
