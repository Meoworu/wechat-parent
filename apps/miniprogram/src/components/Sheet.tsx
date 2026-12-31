import { Image, View } from '@tarojs/components'
import type { PropsWithChildren, ReactNode } from 'react'
import { screenFont } from '../styles/font'
import { PageHeader } from './PageHeader'
import orange from '../assets/orange.png'

export function Sheet({ title, headline, note, children }: PropsWithChildren<{
  title: string, headline?: string, note?: ReactNode
}>) {
  const font = screenFont()
  return <View className={'screen flow' + (parseFloat(font?.fontSize ?? '17') > 19 ? ' large' : '')} style={font}>
    <PageHeader title={title} back />
    {headline && <View className="banner">
      <View className="intro">
        <View className="home-title">{headline}</View>
        {note && <View className="summary">{note}</View>}
      </View>
      <Image className="orange" src={orange} mode="aspectFit" aria-hidden />
    </View>}
    {children}
  </View>
}
