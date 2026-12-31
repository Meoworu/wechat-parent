import { useState } from 'react'
import Taro, { useResize } from '@tarojs/taro'
import { Button, View } from '@tarojs/components'
import { headerLayout } from './header-layout'
import './PageHeader.scss'

export function goBack() {
  if (Taro.getCurrentPages().length > 1) return Taro.navigateBack()
  return Taro.reLaunch({ url: '/pages/home/index' })
}

function measureHeader() {
  if (process.env.TARO_ENV !== 'weapp') return { top: 0, height: 48, inset: 80 }
  const info = Taro.getWindowInfo()
  const top = info.statusBarHeight ?? info.safeArea?.top ?? 0
  return headerLayout(info.windowWidth, top, Taro.getMenuButtonBoundingClientRect?.())
}

export function PageHeader({ title, back = false }: { title: string, back?: boolean }) {
  const [layout, setLayout] = useState(measureHeader)
  useResize(() => setLayout(measureHeader()))
  const { top, height, inset } = layout
  return <View className="header-space" style={{ height: (top + height) + 'px' }}>
    <View className="page-header" style={{ paddingTop: top + 'px', height: height + 'px' }}>
      {back && <Button className="header-back" aria-label="返回" onClick={goBack} hoverClass="header-back-pressed">
        <View className="back-arrow" />
      </Button>}
      <View className="header-title" style={{ margin: '0 ' + inset + 'px' }}>{title}</View>
    </View>
  </View>
}
