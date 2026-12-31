import { FollowUp } from '../../components/FollowUp'
import { PreparationRows } from '../../components/Preparation'
import { screenFont } from '../../styles/font'
import { PageHeader } from '../../components/PageHeader'
import { useCallback, useContext, useEffect, useMemo, useReducer, useRef } from 'react'
import Taro, { useDidShow, useDidHide } from '@tarojs/taro'
import { Button, Image, View } from '@tarojs/components'
import { TaskRow } from '../../components/TaskRow'
import orange from '../../assets/orange.png'
import orangeList from '../../assets/orange-list.png'
import { bus, openDev, today } from '../../services'
import { SessionContext } from '../../services/session'
import { Avatar } from '../../components/Avatar'
import { ChildFilter } from './child-filter'
import { HomeState } from './state'
import './index.scss'

function heading(day: string, current: string) {
  if (day === 'overdue') return '已逾期'
  if (day === 'unknown') return '日期待确认'
  const date = new Date(day + 'T00:00:00Z')
  const delta = (date.getTime() - Date.parse(current + 'T00:00:00Z')) / 86400000
  const label =
    delta === 0 ? '今天' : delta === 1 ? '明天' : date.getUTCMonth() + 1 + '月' + date.getUTCDate() + '日'
  return label + ' · 周' + '日一二三四五六'[date.getUTCDay()]
}

function openTask(id?: string, child?: string) {
  Taro.navigateTo({
    url: '/pages/task/index' + (id ? '?id=' + encodeURIComponent(id) : child ? '?child=' + child : '')
  })
}
export default function Home() {
  const { session, error, reload, directory, refreshDirectory } = useContext(SessionContext)
  const [, update] = useReducer((value) => value + 1, 0)
  const home = useMemo(() => session && new HomeState(bus, session, update, reload), [session, reload])
  const toggle = useCallback((id: string) => home?.toggle(id), [home])
  const visible = useRef(true)
  useDidShow(() => {
    visible.current = true
    refreshDirectory?.()
    home?.refresh(home.childId)
  })
  useDidHide(() => {
    visible.current = false
  })
  useEffect(() => {
    if (!home) return
    home.refresh(home.childId)
    const refresh = setInterval(() => {
      if (visible.current) home.poll()
    }, 3000)
    let day = today()
    const timer = setInterval(() => {
      if (visible.current && today() !== day) {
        day = today()
        home.refresh(home.childId, true)
      }
    }, 1000)
    return () => {
      clearInterval(timer)
      clearInterval(refresh)
    }
  }, [home])
  const font = screenFont()
  const large = parseFloat(font?.fontSize ?? '17') > 19
  const view = home?.view
  const profile = directory?.find((d) => d.familyId === session?.familyId)
  const showGuide = !error && home?.showEmptyGuide
  const hasToday = view?.groups.some((group) => group.day === view.scope.today)
  const summary = !view
    ? ''
    : !hasToday
      ? '今天还没有待办'
      : home?.remaining
        ? '今天还剩 ' + home.remaining + ' 件'
        : '今天都准备好啦'
  return (
    <View className={'screen home' + (large ? ' large' : '') + (showGuide ? ' home-empty' : '')} style={font}>
      <PageHeader title="可爱小日程" />
      <View className="banner">
        <View className="intro">
          {(profile?.name || profile?.avatar) && (
            <View className="home-family">
              <Avatar size="tiny" value={profile.avatar} />
              {profile.name || '我的家庭'}
            </View>
          )}
          <View className="home-title" onLongPress={openDev}>
            我家待办
          </View>
          <View className="summary" aria-live="polite">
            {summary}
          </View>
        </View>
        <Image className="orange" src={orange} mode="aspectFit" aria-hidden />
      </View>
      <View className="schedule">
        {home && (
          <ChildFilter
            childrenList={home.children}
            current={home.childId}
            select={(id) => home.refresh(id, true)}
          />
        )}
        {error && (
          <View className="inline-error" onClick={reload}>
            家庭服务未连接，点此重试
          </View>
        )}
        {home?.error && (
          <View className="inline-error" onClick={() => home.refresh(home.childId, true)}>
            待办还没刷新，点此重试
          </View>
        )}
        {home &&
          view &&
          view.groups.map(({ day, tasks }) => (
            <View className="day" key={day}>
              <View className={'group-title' + (day === 'overdue' || day === 'unknown' ? ' warning' : '')}>
                {heading(day, view.scope.today)}
              </View>
              {tasks.map((task) => (
                <View key={task.taskId}>
                  <TaskRow
                    overdue={day === 'overdue'}
                    task={home.display(task)}
                    status={home.status(task.taskId)}
                    onToggle={toggle}
                    onRetry={() => home.retry(task.taskId)}
                    onOpen={() => openTask(task.taskId)}
                  />
                  {!task.done && !task.activity && task.copyId && task.sourceFacts?.kind === 'meeting' && (
                    <FollowUp task={task} refresh={() => home.refresh(home.childId, true)} />
                  )}
                </View>
              ))}
            </View>
          ))}
        {home &&
          !home.childId &&
          view?.offers?.map((copyId) => (
            <PreparationRows key={copyId} copyId={copyId} refresh={() => home.refresh(undefined, true)} />
          ))}
        {view && (
          <View className="add-one" aria-role="button" onClick={() => openTask(undefined, home?.childId)}>
            <View className="plus" />
            加一件
          </View>
        )}
        {showGuide && (
          <View className="empty-guide">
            <Image className="empty-illustration" src={orangeList} mode="aspectFit" aria-hidden />
            <View>把家长群通知或截图发给小橘，</View>
            <View>就能生成待办清单～</View>
          </View>
        )}
      </View>
      <View className="dock home-actions action-pair">
        <Button
          className="action family-link secondary"
          disabled={!session}
          onClick={() => Taro.navigateTo({ url: '/pages/family/index' })}
        >
          <View className="family-icon" />
          我的家庭
        </Button>
        <Button
          className="action notice"
          disabled={!__CHAT__ && !session}
          onClick={() => Taro.navigateTo({ url: '/pages/notice/index' })}
        >
          <View className="plus" />
          小橘创建
        </Button>
      </View>
    </View>
  )
}
