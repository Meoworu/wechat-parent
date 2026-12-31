import { useState } from 'react'
import { useRouter } from '@tarojs/taro'
import { View } from '@tarojs/components'
import { Sheet } from '../../components/Sheet'
import { bus } from '../../services'
import { activityLabel } from '../../services/activity/share'
import { useRead } from './shared'
const groups = { confirmed: '已确认', pending: '待重确认', declined: '不参加' }
export default function Summary() {
  const { id: activityId = '' } = useRouter().params
  const [group, select] = useState<keyof typeof groups>('confirmed')
  const [page, set] = useState<{ cursor?: string; knownStatsToken?: string }>({})
  const { data: a, fallback } = useRead(
    async () => {
      try {
        return await bus.call('activity.summary', { activityId, group, ...page })
      } catch (e) {
        if (page.cursor && (e as Error).message === 'STALE_VERSION') set({})
        throw e
      }
    },
    group + page.cursor,
    true
  )
  return (
    <Sheet
      title="查看报名"
      headline={a?.status === 'cancelled' ? '取消前记录' : '报名统计'}
      note={a && activityLabel(a.status)}
    >
      {a ? (
        <View className="sheet act-block">
          <View className="section">
            {a.total !== null ? '共 ' + a.total + ' 人 · ' : ''}
            {a.counts.adults} 大 {a.counts.children} 小
          </View>
          <View className="hint">按大家填报的人数统计 · 已加入 {a.joinedFamilyCount} 个其他家庭</View>
          <View className="act-options">
            {(Object.keys(groups) as (keyof typeof groups)[]).map((g) => (
              <View
                className={'act-tab act-chip' + (group === g ? ' selected' : '')}
                key={g}
                aria-role="button"
                onClick={() => {
                  select(g)
                  set({})
                }}
              >
                {groups[g]} {a.counts[g]}
              </View>
            ))}
          </View>
          {a.rows.map((r) => (
            <View className="act-line" key={r.ordinal}>
              {r.ordinal}　{r.alias}
              {r.group !== 'declined' && ' · ' + r.adults + ' 大 ' + r.children + ' 小'}
              {r.group === 'pending' && '（原报，未计入）'}
              {r.joinedFamily && <View className="hint">已加入家庭待办</View>}
            </View>
          ))}
          {!a.rows.length && <View className="hint">暂无记录</View>}
          {a.nextCursor && (
            <View
              className="link"
              onClick={() => set({ cursor: a.nextCursor, knownStatsToken: a.statsToken })}
            >
              下一页
            </View>
          )}
          {page.cursor && (
            <View className="link" onClick={() => set({})}>
              回到第一页
            </View>
          )}
        </View>
      ) : (
        fallback
      )}
    </Sheet>
  )
}
