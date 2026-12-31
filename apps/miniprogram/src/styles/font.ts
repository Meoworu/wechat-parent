import Taro from '@tarojs/taro'

export function screenFont() {
  if (process.env.TARO_ENV !== 'weapp') return
  const info = Taro.getAppBaseInfo?.() as { fontSizeSetting?: number } | undefined
  // 正文以 17px 为基准，微信大字每增加 2px，页面增加 1px。
  const extra = Math.max(0, (info?.fontSizeSetting ?? 17) - 17)
  return { fontSize: 17 + extra / 2 + 'px' }
}
