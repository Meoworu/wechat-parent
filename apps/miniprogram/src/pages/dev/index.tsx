import { useContext } from 'react'
import Taro from '@tarojs/taro'
import { View } from '@tarojs/components'
import { handoffScene, sceneNow } from '../../services/mock/handoff'
import { runtime, store } from '../../services/mock'
import { SessionContext } from '../../services/session'
import { Sheet } from '../../components/Sheet'

export default function Dev() {
  const { reload } = useContext(SessionContext)
  const latest = store.data.cards.filter((c) => c.state === 'active').reverse()
  function select(actor: typeof runtime.actor, family?: string) {
    runtime.actor = actor
    runtime.online = true
    if (family) runtime.select(family)
    reload()
    Taro.reLaunch({ url: '/pages/home/index' })
  }
  function apply(change: () => void) {
    change()
    Taro.navigateBack()
  }
  function sample(example: string) {
    if (example === 'timeout') runtime.parseFault = 'timeout'
    if (example === 'photo') runtime.parseFault = 'cleanup'
    Taro.redirectTo({ url: '/pages/notice/index?sample=' + example })
  }
  function card(ref: string, fail = false) {
    if (fail) runtime.nextWrite = 'fail'
    Taro.redirectTo({ url: '/pages/class/index?ref=' + ref })
  }
  return (
    <Sheet title="模拟场景">
      <View className="sheet">
        <View className="section">家庭</View>
        <View className="link" onClick={() => select('mock-owner')}>
          A 家 · 家长
        </View>
        <View className="link" onClick={() => select('mock-grandma')}>
          A 家 · 预置家人
        </View>
        <View className="link" onClick={() => select('mock-b')}>
          B 家 · 初始空家庭
        </View>
        <View className="link" onClick={() => select('mock-b-member')}>
          B 家 · 家人
        </View>
        <View className="link" onClick={() => select('mock-c')}>
          C 家 · 两个孩子与长标题
        </View>
        {store.data.memberships
          ?.filter(
            (m) =>
              m.role === 'member' &&
              m.state === 'active' &&
              m.caregiverId &&
              [...(store.data.invitations ?? []), ...(store.data.general ?? [])].some(
                (i) =>
                  i.familyId === m.familyId && i.caregiverId === m.caregiverId && i.acceptedBy === m.actorId
              )
          )
          .map((m) => (
            <View
              className="link joined"
              key={m.familyId + m.actorId}
              onClick={() => select(m.actorId as typeof runtime.actor, m.familyId)}
            >
              {m.familyId} 家 ·{' '}
              {store.data.rosters[m.familyId].caregivers.find((c) => c.caregiverId === m.caregiverId)?.label}
              （已受邀）
            </View>
          ))}
        <View className="section">单次帮忙 · 示例家庭</View>
        <View
          className="link demo-help"
          onClick={() => {
            if (!store.data.rosters.D) {
              const added = handoffScene()
              store.data.memberships!.push(
                ...added.memberships!.filter(
                  (m) => m.familyId === 'D' && !store.data.memberships!.some((x) => x.actorId === m.actorId)
                )
              )
              for (const m of store.data.memberships!.filter((m) => m.familyId === 'D'))
                m.caregiverId = added.memberships!.find((x) => x.actorId === m.actorId)?.caregiverId
              store.commit(
                {
                  ...store.data,
                  tasks: [...store.data.tasks, ...added.tasks],
                  rosters: { ...store.data.rosters, D: added.rosters.D },
                  reminders: [...(store.data.reminders ?? []), ...(added.reminders ?? [])]
                },
                'D'
              )
            }
            if (runtime.now().getTime() < sceneNow) runtime.setTime(sceneNow)
            select('help-mom')
          }}
        >
          妈妈 · 请人接大宝
        </View>
        {store.data.rosters.D && (
          <>
            <View className="link" onClick={() => select('help-gran')}>
              奶奶 · 原负责人
            </View>
            <View className="link" onClick={() => select('help-dad')}>
              爸爸 · 家人
            </View>
            <View className="link" onClick={() => select('help-admin')}>
              管理者
            </View>
            <View
              className="link urgent-help"
              onClick={() => apply(() => runtime.setTime(sceneNow + 1800000))}
            >
              模拟 16:00
            </View>
          </>
        )}
        <View className="section">整理通知</View>
        <View className="link" onClick={() => sample('spring')}>
          春游原文与更正
        </View>
        <View className="link" onClick={() => sample('conflict')}>
          时间冲突与地点待定
        </View>
        <View
          className="link demo-rain"
          onClick={() =>
            apply(() => {
              runtime.setTime(Date.parse('2026-12-29T19:00:00+08:00'))
              runtime.eveRain = true
            })
          }
        >
          春游前晚模拟有雨
        </View>
        <View className="link" onClick={() => sample('timeout')}>
          首次解析超时
        </View>
        <View className="link" onClick={() => sample('photo')}>
          截图失败与清理重试
        </View>
        <View className="section">班级清单</View>
        <View className="link" onClick={() => card('unavailable')}>
          失效卡片
        </View>
        <View className="link" onClick={() => card(latest[0].ref, true)}>
          下次领取失败 · 最近的卡片
        </View>
        {latest.map((item, i) => (
          <View className="link" key={item.ref} onClick={() => card(item.ref)}>
            {item.ref === 'class-spring'
              ? '固定春游卡'
              : '模拟卡 ' + (latest.length - i - 1) + ' · ' + item.title}
          </View>
        ))}
        <View className="section">提醒模拟</View>
        {(['success', 'denied', 'cancel', 'failed', 'unsupported'] as const).map((result, i) => (
          <View
            className="link calendar-mode"
            key={result}
            onClick={() =>
              apply(() => {
                runtime.calendarResult = result
              })
            }
          >
            手机日历 · {['允许', '拒绝', '取消', '写入失败', '设备不支持'][i]}
            {runtime.calendarResult === result ? '（当前）' : ''}
          </View>
        ))}
        {(['accepted', 'denied', 'unknown'] as const).map((result, i) => (
          <View
            className="link wechat-mode"
            key={result}
            onClick={() =>
              apply(() => {
                runtime.subscriptionResult = result
              })
            }
          >
            微信单次 · {['同意', '拒绝', '未授权'][i]}
            {runtime.subscriptionResult === result ? '（当前）' : ''}
          </View>
        ))}
        <View
          className="link template"
          onClick={() =>
            apply(() => {
              runtime.templateAvailable = !runtime.templateAvailable
            })
          }
        >
          {runtime.templateAvailable ? '模拟缺少模板' : '恢复模拟模板'}
        </View>
        <View className="section">网络与时间</View>
        <View
          className="link"
          onClick={() =>
            apply(() => {
              runtime.nextWrite = 'fail'
            })
          }
        >
          下次保存失败
        </View>
        <View
          className="link"
          onClick={() =>
            apply(() => {
              runtime.nextWrite = 'loseReply'
            })
          }
        >
          下次丢失响应
        </View>
        <View
          className="link"
          onClick={() =>
            apply(() => {
              runtime.advanceDay()
            })
          }
        >
          跨到明天
        </View>
        <View
          className="link"
          onClick={() =>
            apply(() => {
              runtime.agentAvailable = !runtime.agentAvailable
            })
          }
        >
          {runtime.agentAvailable ? '停用小橘子' : '恢复小橘子'}
        </View>
        <View
          className="link"
          onClick={() =>
            apply(() => {
              runtime.online = !runtime.online
            })
          }
        >
          {runtime.online ? '模拟断网' : '恢复网络'}
        </View>
        <View
          className="link"
          onClick={() =>
            apply(() => {
              runtime.delay = runtime.delay ? 0 : 1200
            })
          }
        >
          {runtime.delay ? '取消延迟' : '延迟 1.2 秒'}
        </View>
      </View>
    </Sheet>
  )
}
