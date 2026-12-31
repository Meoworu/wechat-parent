import { useState } from 'react'
import Taro from '@tarojs/taro'
import { Button, View } from '@tarojs/components'
import { Sheet } from '../../components/Sheet'
import { activityLabel, responseLabel } from '../../services/activity/share'
import { bus } from '../../services'
import { useRead, go, detail } from './shared'
const tabs = { hosted: '我发起的', replied: '我回复的', personal: '个人日程' }
export default function Mine() {
  const [section, select] = useState<keyof typeof tabs>('hosted'),
    [cursor, page] = useState<string>()
  const { data, fallback } = useRead(() => bus.call('activity.mine', { section, cursor }), section + cursor)
  return (
    <Sheet title="我的活动" headline="我的活动" note="从邀请回看最新安排">
      <View className="sheet act-block">
        <View className="act-options">
          {(Object.keys(tabs) as (keyof typeof tabs)[]).map((k) => (
            <View
              className={'act-tab act-chip' + (section === k ? ' selected' : '')}
              aria-role="button"
              key={k}
              onClick={() => {
                select(k)
                page(undefined)
              }}
            >
              {tabs[k]}
            </View>
          ))}
        </View>
        {data ? (
          data.rows.length ? (
            data.rows.map((a) => (
              <View
                key={a.activityId}
                className="act-line act-mine"
                aria-role="button"
                onClick={() => go('index', a.ref)}
              >
                <View className="section content-title">{a.detail.title}</View>
                <View>{detail(a.adopted ?? a.detail)}</View>
                <View className="hint">
                  {activityLabel(a.status)} ·{' '}
                  {section === 'personal' && !a.joined
                    ? '已解除'
                    : section === 'hosted'
                      ? '查看邀请与报名'
                      : responseLabel(a)}
                </View>
              </View>
            ))
          ) : (
            <View className="hint">这里还没有活动</View>
          )
        ) : (
          fallback
        )}
        {data?.nextCursor && (
          <View className="link" onClick={() => page(data.nextCursor)}>
            下一页
          </View>
        )}
        {cursor && (
          <View className="link" onClick={() => page(undefined)}>
            回到第一页
          </View>
        )}
        <Button className="action" onClick={() => Taro.navigateTo({ url: '/pages/notice/index' })}>
          找小橘发起活动
        </Button>
      </View>
    </Sheet>
  )
}
