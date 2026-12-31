import { useContext, useEffect, useRef, useState } from 'react'
import Taro, { useDidShow, useDidHide, useRouter } from '@tarojs/taro'
import { Button, View } from '@tarojs/components'
import { Sheet } from '../../components/Sheet'
import { SessionContext } from '../../services/session'
import { bus } from '../../services'
import { activePage } from '../../services/activity/client'
import type { PublicationRow, FirstRow } from '@orange/contracts'
import { sameScope } from '../../services/chat/session'
import { classCard, privateMenu } from '../../services/share'

export default function Publications() {
  const { session, reload } = useContext(SessionContext)
  const { publicationId } = useRouter().params
  const [items, set] = useState<(PublicationRow | FirstRow)[]>([])
  const [next, cursor] = useState<string>()
  const [count, total] = useState(0)
  const [error, fail] = useState(false)
  const [busy, wait] = useState(false)
  const [scope] = useState(activePage)
  const hidden = useRef(false)
  function clear() {
    scope.clear()
    set([])
    cursor(undefined)
    total(0)
  }
  async function read(more = false) {
    if (!session) return
    const current = scope.start()
    fail(false)
    wait(true)
    try {
      const active = await bus.call('session.open', {})
      if (!current()) return
      if (!sameScope(session, active)) {
        clear()
        reload()
        return
      }
      const input = { familyId: session.familyId, cursor: more ? next : undefined }
      const page = publicationId
        ? await bus.call('class.claims', { ...input, publicationId })
        : await bus.call('class.publications', input)
      if (!current()) return
      if ('total' in page) total(page.total)
      set((before) => (more ? [...before, ...page.rows] : page.rows))
      cursor(page.nextCursor)
    } catch {
      if (current()) {
        clear()
        fail(true)
        wait(false)
      }
    } finally {
      if (current()) wait(false)
    }
  }
  useEffect(() => {
    clear()
    void read()
    return scope.clear
  }, [session])
  useDidHide(() => {
    hidden.current = true
    clear()
  })
  useDidShow(() => {
    privateMenu()
    if (hidden.current) {
      hidden.current = false
      void read()
    }
  })
  return (
    <Sheet
      title={publicationId ? '查看领取' : '我发布的任务'}
      headline={publicationId ? '首次领取' : '我发布的任务'}
      note="仅统计首次领取"
    >
      <View className="sheet">
        {publicationId && !error && !busy && <View className="section">本版 {count} 家</View>}
        {items.map((item) =>
          'ordinal' in item ? (
            <View key={item.ordinal} className="person-item">
              {item.ordinal}　{item.alias || '未填称呼'} · 已领取
            </View>
          ) : (
            <View className="sheet" key={item.publicationId}>
              <View className="section content-title">
                {item.title} · 第 {item.sourceRevision} 版
              </View>
              <View className="hint">
                {item.feedbackMode === 'legacy'
                  ? '未开启领取反馈'
                  : '本版 ' + item.claimCount + ' 家 · 各版共 ' + item.sourceTotal + ' 家'}
              </View>
              <View className="line-actions">
                <View
                  className="link publication-open"
                  aria-role="button"
                  onClick={() => Taro.navigateTo({ url: classCard(item.classRef).path })}
                >
                  打开清单
                </View>
                {item.feedbackMode === 'first' && (
                  <View
                    className="link publication-claims"
                    aria-role="button"
                    onClick={() =>
                      Taro.navigateTo({
                        url: '/pages/publications/index?publicationId=' + item.publicationId
                      })
                    }
                  >
                    查看领取
                  </View>
                )}
                <View
                  className="link publication-share"
                  aria-role="button"
                  onClick={() =>
                    Taro.navigateTo({
                      url:
                        '/pages/preview/index?source=' +
                        item.sourceId +
                        '&version=' +
                        item.sourceRevision +
                        '&publicationId=' +
                        item.publicationId
                    })
                  }
                >
                  再次分享
                </View>
              </View>
            </View>
          )
        )}
        {busy ? (
          <View className="hint">正在核对…</View>
        ) : error ? (
          <Button className="action" onClick={() => read()}>
            重新查看
          </Button>
        ) : next ? (
          <View className="link center" onClick={() => read(true)}>
            下一页
          </View>
        ) : (
          !items.length && <View className="hint">{publicationId ? '还没人领取' : '还没有发布过任务'}</View>
        )}
      </View>
    </Sheet>
  )
}
