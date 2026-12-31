import { useContext, useState } from 'react'
import Taro, { useRouter, useShareAppMessage } from '@tarojs/taro'
import { Button, View } from '@tarojs/components'
import { type ActivityOpen, type ActivityState } from '@orange/contracts'
import { PersonalReminder } from '../../components/Reminder'
import { Sheet } from '../../components/Sheet'
import { bus, shareHint } from '../../services'
import { newId } from '../../services/write'
import { SessionContext } from '../../services/session'
import { familyName } from '../../services/roster'
import { safeCard } from '../../services/share'
import { activityLabel, invitationCard, responseLabel } from '../../services/activity/share'
import { link, type Target } from '../../services/activity/join'
import { go, detail, Facts, useWork, useRead } from './shared'

export default function Invitation() {
  const { ref = '' } = useRouter().params
  const { data: a, fallback, refresh } = useRead(() => bus.call('activity.open', { ref }), ref, true)
  const [share, ready] = useState<ActivityOpen>()
  const work = useWork()
  const allowed = (k: string) => a?.allowedActions.includes(k)
  const canShare = share && share.version === a?.version && allowed('share')
  useShareAppMessage((event) => {
    if (!a || !canShare || shareHint || event.from !== 'button') return safeCard
    return { ...safeCard, ...invitationCard(a.detail, ref, a.status) }
  })
  const r = a?.myResponse
  return (
    <Sheet
      title="活动邀请"
      headline={a && activityLabel(a.status)}
      note={a && (a.total === null ? '请检查已添加的手机日历' : '已报 ' + a.total + ' 人 · 按填报人数统计')}
    >
      {a ? (
        <View className="act-block">
          <View className="sheet">
            <Facts d={a.detail} />
            {a.status !== 'cancelled' && r && (
              <View className="act-line">
                {responseLabel(a)}
                {r.pending && r.confirmed && <View className="hint">上次确认　{detail(r.confirmed)}</View>}
              </View>
            )}
            {allowed('reply') && (
              <View className="act-options">
                <Button
                  className="action secondary act-no"
                  onClick={() => Taro.navigateTo({ url: '/pages/activity/reply?ref=' + ref + '&no=1' })}
                >
                  不参加
                </Button>
                <Button className="action act-yes" onClick={() => go('reply', ref)}>
                  {r?.pending ? '重新确认' : r?.choice === 'yes' ? '修改人数' : '参加'}
                </Button>
              </View>
            )}
            {allowed('summary') && (
              <View
                className="link act-summary"
                aria-role="button"
                onClick={() => Taro.navigateTo({ url: '/pages/activity/summary?id=' + a.activityId })}
              >
                查看报名
              </View>
            )}
            {allowed('share') &&
              (canShare ? (
                <Button
                  className="action secondary act-share"
                  openType={shareHint ? undefined : 'share'}
                  onClick={shareHint ? () => go('index', ref) : undefined}
                >
                  {shareHint ? '模拟打开卡片' : '转发活动邀请'}
                </Button>
              ) : (
                <Button
                  className="action secondary act-continue"
                  disabled={work.busy}
                  onClick={() =>
                    work.run(async () => {
                      const open = await bus.call('activity.open', { ref })
                      if (open.status !== 'open' || open.version !== a.version) {
                        refresh()
                        return
                      }
                      ready(open)
                    })
                  }
                >
                  {allowed('summary') ? '已发布 · 继续邀请' : '转发邀请'}
                </Button>
              ))}
            {work.error && <View className="problem">{work.error}</View>}
            {allowed('cancel') && (
              <View className="line-actions">
                {allowed('change') && (
                  <View className="link act-edit" onClick={() => go('change', ref)}>
                    修改活动
                  </View>
                )}
                <View
                  className="link act-cancel"
                  onClick={() => Taro.navigateTo({ url: '/pages/activity/change?ref=' + ref + '&cancel=1' })}
                >
                  取消活动
                </View>
              </View>
            )}
          </View>
          {r && <Targets a={a} token={ref} key={a.version + '-' + r.responseVersion} />}
          <View className="link center" onClick={() => Taro.navigateTo({ url: '/pages/activity/mine' })}>
            我的活动
          </View>
        </View>
      ) : (
        fallback
      )}
    </Sheet>
  )
}

function Targets({ a, token }: { a: ActivityOpen; token: string }) {
  const { session, directory } = useContext(SessionContext)
  const [family, select] = useState(false)
  const target: Target =
    family && session ? { targetKind: 'family', familyId: session.familyId } : { targetKind: 'personal' }
  const {
    data: s,
    refresh,
    fallback
  } = useRead(() => bus.call('activity.status', { ref: token, ...target }), JSON.stringify(target))
  const { run, error, busy } = useWork()
  const [review, set] = useState<ActivityState>()
  const canJoin = a.allowedActions.includes('join')
  const apply = (mode: 'keep' | 'apply' | 'join' | 'unlink') =>
    run(async () => {
      if (!s) return
      if (mode === 'join' && s.outdated) {
        set(await bus.call('activity.status', { ref: token, ...target, review: true }))
        return
      }
      await link(bus, a, token, target, review ?? s, newId(), mode)
      set(undefined)
      refresh()
    })
  return (
    <View className="sheet">
      <View className="section">我的安排</View>
      <View className="act-options">
        {[false, true].map((k) =>
          k && !session ? null : (
            <View
              key={String(k)}
              aria-role="button"
              className={'act-chip act-target' + (k === family ? ' selected' : '')}
              onClick={() => {
                if (!busy) {
                  select(k)
                  set(undefined)
                }
              }}
            >
              {k ? '家庭待办' : '个人日程'}
            </View>
          )
        )}
      </View>
      {s ? (
        <View>
          <View className="hint">
            {family && session
              ? familyName(session, session.familyId, directory) + ' · 全家可见活动安排，发起人可见已加入标记'
              : '只对本人可见'}
            {a.status === 'cancelled' ? ' · 历史安排' : s.joined ? ' · 已加入' : ''}
          </View>
          {s.adopted && (
            <View className="act-line">
              {s.adopted.title} · {detail(s.adopted)}
              {s.outdated && <View className="hint">待更新，请检查手机日历。</View>}
            </View>
          )}
          {s.personalId && s.joined && canJoin && s.adopted && !s.outdated && (
            <PersonalReminder personalId={s.personalId} d={s.adopted} version={a.arrangementRevision} />
          )}
          {s.taskId && (
            <View
              className="link act-view"
              onClick={() => Taro.navigateTo({ url: '/pages/task/index?id=' + s.taskId })}
            >
              查看家庭安排
            </View>
          )}
          {review && canJoin ? (
            <View>
              <View className="hint">新安排</View>
              <Facts d={a.detail} />
              <View className="hint">保留私人时间和进度。改期或改地点会停用旧提醒和帮忙。</View>
              <Button className="action act-update" disabled={busy} onClick={() => apply('apply')}>
                确认更新并加入
              </Button>
              {review.conflict && (
                <Button className="action secondary" onClick={() => apply('keep')}>
                  保留本家标题并更新
                </Button>
              )}
              <View className="link" onClick={() => set(undefined)}>
                返回
              </View>
            </View>
          ) : (
            canJoin &&
            (!s.joined || s.outdated) && (
              <Button className="action act-join" disabled={busy} onClick={() => apply('join')}>
                {s.outdated ? '核对更新' : family ? '加入家庭待办' : '加入个人日程'}
              </Button>
            )
          )}
          {s.joined && (
            <View className="link act-unlink" onClick={() => apply('unlink')}>
              解除我的关联
            </View>
          )}
          {error && (
            <View
              className="problem"
              onClick={() => {
                set(undefined)
                refresh()
              }}
            >
              {error} 点此刷新
            </View>
          )}
        </View>
      ) : (
        fallback
      )}
    </View>
  )
}
