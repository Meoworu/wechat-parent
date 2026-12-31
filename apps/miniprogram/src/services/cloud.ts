import { resumeClaim } from './claim'
import Taro from '@tarojs/taro'
import { CommandError, type Bus, type Result, type Session } from '@orange/contracts'

const env = 'payable-kingfisher-d3c47f7499227'
let initialized = false
let scope: Pick<Session, 'actorId' | 'familyId' | 'membershipGeneration'> | undefined
let opening = 0
export async function invoke<T>(name: string, action: string, input: object): Promise<T> {
  const write = 'operationId' in input && action !== 'operation.status'
  try {
    if (!initialized) {
      if (Taro.getAccountInfoSync().miniProgram.appId !== 'wx48d26c4c06bdfdbe')
        throw new CommandError('FORBIDDEN')
      Taro.cloud.init({ env, traceUser: false })
      initialized = true
    }
    const reply = await Taro.cloud.callFunction({
      name,
      config: { env },
      data: { action, input, scope: name === 'orangeFamily' ? scope : undefined }
    })
    const result = reply.result as Result<T>
    if (!result || typeof result.ok !== 'boolean') throw Error()
    if (!result.ok) throw new CommandError(result.code)
    return result.data
  } catch (e) {
    if (e instanceof CommandError) throw e
    throw new CommandError(write ? 'CHECK_STATUS' : 'OFFLINE')
  }
}
export const bus: Bus = {
  async call(action, input) {
    if (action === 'checklist.claim' || action === 'preparation.apply') {
      const x = input as import('@orange/contracts').Input<'checklist.claim' | 'preparation.apply'>
      const original = scope
      return (await resumeClaim(
        () => invoke('orangeFamily', action, x),
        () =>
          original?.familyId === scope?.familyId &&
          original?.actorId === scope?.actorId &&
          original?.membershipGeneration === scope?.membershipGeneration
      )) as import('@orange/contracts').Output<typeof action>
    }
    return invoke<import('@orange/contracts').Output<typeof action>>('orangeFamily', action, input)
  }
}
// 只有应用显式打开会话才换代。旧页面的权限探测不能把新代次赋给旧表单。
export async function openSession() {
  const seq = ++opening
  scope = undefined
  const session = await bus.call('session.open', {})
  if (seq === opening) {
    const { familyId, actorId, membershipGeneration } = session
    scope = { familyId, actorId, membershipGeneration }
  }
  return session
}
export const familyNow = () => Date.now()
export const today = () => new Date(Date.now() + 28800000).toISOString().slice(0, 10)
export const noticeExample = (_?: string): { text: string; correction?: string } | undefined => undefined
export const openDev = undefined
export const photoHint = ''
export const shareHint = ''
export const actorPrefix = ''
export const confirmTransfer = async () => false
export const cardActors: readonly { id: string; label: string }[] = []
export const switchActor = (_: number) => {}
export const recipients = (): string[] => []
export const helpLabels = { share: '确认发起', again: '确认重新发起', open: '', role: '' }
export const simulate = { start: (_: string) => {}, consume: (_: string) => false }
export const receive = (_: number) => bus
export const rememberCard = (_: import('@orange/contracts').TaskRef, _ref: string) => {}
export const lastCard = (_: import('@orange/contracts').TaskRef): string | undefined => undefined
export async function openOriginal(
  t: import('@orange/contracts').TaskRef,
  reload: () => void,
  client: import('@orange/contracts').Bus
) {
  try {
    const active = await client.call('session.open', {})
    if (active.familyId !== t.familyId) {
      const { selectHome } = await import('./write')
      await selectHome(client, t.familyId)
      reload()
    }
    await Taro.reLaunch({ url: '/pages/task/index?id=' + encodeURIComponent(t.taskId) })
  } catch {
    void Taro.showToast({ title: '请重新核对家庭', icon: 'none' })
  }
}
export const inviteDemo = { label: '', recipient: '', open: (_reload: () => void, _path: string) => {} }
export const reminderLabels = {
  calendar: '添加到手机日历',
  wechat: '授权一次',
  added: '已添加到日历',
  note: ''
}
export { writeCalendar, authorizeOnce } from './collaboration'
export { parseNotification } from './notice'
import { cloudRecognition } from './chat/adapter'
export const recognition = cloudRecognition(invoke)
