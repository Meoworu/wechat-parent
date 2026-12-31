import Taro from '@tarojs/taro'
import cover from '../assets/orange-list.png'
export function privateMenu() {
  if (process.env.TARO_ENV === 'weapp')
    void Taro.hideShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] }).catch(() => {})
}
export function classCard(ref: string) {
  return { title: '班级清单', imageUrl: cover, path: '/pages/class/index?ref=' + encodeURIComponent(ref) }
}
export const safeCard = { title: '可爱小日程', imageUrl: cover, path: '/pages/home/index' }
