import Taro from '@tarojs/taro'
import { scanDue, scheduledRows } from './collaboration'
import { simulation } from './simulation'
import { identities } from './claim'
import { examples, mockChat } from './notice'
import { Runtime } from './runtime'
import { groupedSpring, scenes } from './scenes'
import { Store } from './store'
import { createSchedule, spring } from './schedule'

export const noticeExample = (name?: string) =>
  name === 'spring' || name === 'timeout' || name === 'conflict' ? examples[name] : undefined

const storage = 'orange:mock:spring:v2'
export const runtime = new Runtime()
runtime.randomBytes = async () => new Uint8Array((await Taro.getRandomValues({ length: 24 })).randomValues)
const legacy = Taro.getStorageSync('orange:mock:spring:v1')
const prior = legacy ? scenes(legacy) : undefined
if (prior) delete prior.identityPrompt
export const store = new Store(Taro.getStorageSync(storage) || prior || groupedSpring(spring()), (data) =>
  Taro.setStorageSync(storage, data)
)
import { resumeClaim } from '../claim'
import type { Bus, Input, Output } from '@orange/contracts'
const direct = createSchedule(runtime, [], undefined, undefined, store)
export const bus: Bus = {
  async call(action, input) {
    if (action !== 'checklist.claim') return direct.call(action, input)
    const x = input as Input<'checklist.claim'>,
      start = runtime.session(x.familyId)
    return (await resumeClaim(
      () => direct.call('checklist.claim', x),
      () =>
        runtime.actor === start.actorId &&
        runtime.session(x.familyId).membershipGeneration === start.membershipGeneration
    )) as Output<typeof action>
  }
}

// 只推进本地模拟状态，不接入微信发送通道。回到前台时也会跳过过期窗口。
const onCommand = runtime.beforeCommand
runtime.beforeCommand = () => {
  onCommand?.()
  if (scheduledRows(store.data).some((r) => r.state === 'scheduled' && r.fireAt <= runtime.now().getTime())) {
    void scanDue(store, runtime, async () => 'accepted').catch(() => {})
  }
}

export const familyNow = () => runtime.now().getTime()
export const today = () => runtime.today()
export const openDev = () => Taro.navigateTo({ url: '/pages/dev/index' })

export const photoHint = '截图只模拟春游样例，不上传。'
export const actorPrefix = '模拟身份 · '
export const shareHint = ' · 本地模拟'
export async function confirmTransfer() {
  const result = await Taro.showModal({
    title: '模拟转发到班级群',
    content: '仅在本机打开收卡页，不会发送微信消息。',
    confirmText: '模拟转发',
    cancelText: '取消'
  })
  return result.confirm
}
export const cardActors = identities
export function switchActor(index: number) {
  runtime.actor = identities[index].id
}

// 独立模拟收卡客户端，不切换原页面的家长会话。
export const helpLabels = {
  share: '确认并模拟分享',
  again: '确认并模拟重发',
  open: '模拟打开卡片',
  role: '模拟收卡'
}
export const simulate = simulation()
export function recipients() {
  const labels = ['舅舅', '另一位收卡人']
  if (runtime.session().familyId === 'D') labels.push('爸爸（示例家庭）')
  return labels
}
const clients = (['mock-b', 'mock-b-member', 'help-dad', 'mock-c', 'mock-grandma'] as const).map((actor) => {
  const rt = new Runtime()
  rt.actor = actor
  rt.now = () => runtime.now()
  const bus = createSchedule(rt, [], undefined, undefined, store)
  return { bus, rt }
})
export function receive(index: number) {
  if (index < 0) return bus
  const client = clients[runtime.session().familyId === 'B' ? index + 3 : index]
  client.rt.online = runtime.online
  return client.bus
}
const cards = new Map<string, string>()
export function rememberCard(t: import('@orange/contracts').TaskRef, ref: string) {
  cards.set(JSON.stringify([t.familyId, t.taskId]), ref)
}
export function lastCard(t: import('@orange/contracts').TaskRef) {
  return cards.get(JSON.stringify([t.familyId, t.taskId]))
}
export function openOriginal(
  t: import('@orange/contracts').TaskRef,
  reload: () => void,
  client: import('@orange/contracts').Bus
) {
  const active = clients.find((c) => c.bus === client)
  if (active) runtime.actor = active.rt.actor
  runtime.select(t.familyId)
  reload()
  return Taro.reLaunch({ url: '/pages/task/index?id=' + encodeURIComponent(t.taskId) })
}

// 仅在本次运行保留卡片入口。
export const inviteDemo = {
  label: '模拟邀请',
  recipient: '换成受邀家人打开',
  open(reload: () => void, path: string) {
    const familyId = runtime.session().familyId
    const actor = identities.find(
      (a) =>
        !runtime.memberships.some(
          (m) => m.familyId === familyId && m.actorId === a.id && m.state === 'active'
        ) && ['mock-b', 'mock-c', 'mock-b-member', 'mock-owner'].includes(a.id)
    )
    if (!actor) return Taro.showToast({ title: '暂无其他模拟账号', icon: 'none' })
    runtime.actor = actor.id
    reload()
    return Taro.reLaunch({ url: path })
  }
}

export const reminderLabels = {
  calendar: '模拟添加到日历',
  wechat: '模拟授权一次',
  added: '模拟添加成功，未写入手机。',
  note: '本机模拟，不写入手机，也不发送微信消息。'
}
export const writeCalendar: import('../calendar').CalendarAdapter = async (event) => {
  if (!event.alarm || !event.startTime) return 'failed'
  return runtime.calendarResult
}
export const authorizeOnce = async () => runtime.subscriptionResult
export const parseNotification = (x: import('@orange/contracts').Input<'notice.parse'>, _path?: string) =>
  bus.call('notice.parseActivities', x)
export const openSession = () => bus.call('session.open', {})
import { localRecognition } from '../chat/adapter'
export const recognition = localRecognition(
  () => runtime.actor,
  (x) => mockChat(runtime, x)
)
// 演示包不上传图片、不调用模型，仅演示卡片如何核对和更正。
recognition.image = async (x, current) => {
  if (!current()) throw new Error()
  return recognition.interpret({
    kind: 'text',
    date: x.date,
    timezone: x.timezone,
    operationId: x.operationId,
    partId: x.partId,
    attempt: x.attempt,
    segments: [{ segmentId: x.partId, text: examples.spring.text + (x.caption ?? '') }]
  })
}
