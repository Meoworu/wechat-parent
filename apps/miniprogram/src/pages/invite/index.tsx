import { useContext, useEffect, useRef, useState } from 'react'
import Taro, { useRouter, useDidShow, useDidHide } from '@tarojs/taro'
import { Button, Input, View } from '@tarojs/components'
import type { OpenedInvite, Session } from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { Avatar } from '../../components/Avatar'
import { SelectionSheet } from '../../components/SelectionSheet'
import { AvatarEditor } from '../family/AvatarEditor'
import { SessionContext, scopeKey } from '../../services/session'
import { bus, actorPrefix, cardActors } from '../../services'
import { operationFor, selectHome } from '../../services/write'
import { deadline, inviteReference } from './route'
import '../family/index.scss'
import './index.scss'

const home = () => Taro.reLaunch({ url: '/pages/home/index' })
export default function InvitePage() {
  const { session, error, reload } = useContext(SessionContext)
  const ref = inviteReference(useRouter().params)
  if (!session || !ref)
    return (
      <Sheet title="家庭邀请">
        <View className="sheet">
          <View onClick={error ? reload : undefined}>
            {!ref ? '邀请不可用' : error ? '暂时无法核对，点此重试' : '正在核对邀请'}
          </View>
          <Button className="action secondary" onClick={home}>
            返回我家
          </Button>
        </View>
      </Sheet>
    )
  return <Recipient key={scopeKey(session) + ref} session={session} inviteRef={ref} />
}
function Recipient({ session, inviteRef }: { session: Session; inviteRef: string }) {
  const { reload } = useContext(SessionContext)
  const [view, show] = useState<OpenedInvite>(),
    [name, enter] = useState(''),
    [avatar, photo] = useState<string | null>()
  const [missing, mark] = useState(false)
  const [role, chooseRole] = useState(''),
    [custom, write] = useState(''),
    [message, warn] = useState(''),
    [busy, wait] = useState(false)
  const op = useRef(operationFor()),
    lock = useRef(false),
    seq = useRef(0),
    visible = useRef(true)
  const label = role === '其他' ? custom.trim() : role
  const pending = view?.state === 'pending' ? view : undefined
  const general = pending?.mode === 'general'
  const target = pending?.mode === 'targeted' ? pending.targetLabel : label
  function reset() {
    enter('')
    photo(undefined)
    chooseRole('')
    write('')
  }
  async function read() {
    const n = ++seq.current
    try {
      const next = await bus.call('invite.open', { inviteRef })
      if (n !== seq.current || !visible.current) return
      if (next.state !== 'pending') reset()
      show((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
      warn('')
      return next
    } catch (e) {
      if (n !== seq.current) return
      const gone = ['LINK_UNAVAILABLE', 'FORBIDDEN'].includes((e as { code: string }).code)
      if (gone) reset()
      show(undefined)
      warn(gone ? '邀请不可用，请联系家人。' : '暂时无法核对，请重试')
    }
  }
  useEffect(() => {
    void read()
    return () => {
      seq.current++
      visible.current = false
    }
  }, [])
  useDidHide(() => {
    visible.current = false
    seq.current++
    show(undefined)
  })
  useDidShow(() => {
    if (!visible.current) {
      visible.current = true
      void read()
    }
  })
  useEffect(() => {
    if (view?.state !== 'reviewing' && view?.state !== 'pending') return
    const timer = setInterval(() => {
      if (visible.current && !lock.current) void read()
    }, 4000)
    return () => clearInterval(timer)
  }, [view])
  async function verifyRecipient() {
    const current = await bus.call('session.open', {})
    return visible.current && current.actorId === session.actorId
  }
  async function recover(previous: OpenedInvite) {
    if (!visible.current) return
    const next = await read()
    if (next?.state === previous.state) warn('请核对当前状态，需要时再试一次')
  }
  async function accept() {
    if (lock.current || !view || view.state === 'ended') return
    if (general && !label) {
      mark(true)
      return
    }
    lock.current = true
    wait(true)
    warn('')
    seq.current++
    try {
      if (!(await verifyRecipient())) return
      if (view.state === 'accepted') {
        await selectHome(bus, view.familyId)
        reload()
        await home()
        return
      }
      const w = { inviteRef, expectedVersion: view.version }
      const profile = { ...(name.trim() ? { displayName: name.trim() } : {}), ...(avatar ? { avatar } : {}) }
      const operationId = op.current([w, profile, view.state, label])
      if (view.state === 'reviewing') await bus.call('invite.withdraw', { ...w, operationId })
      else if (general)
        await bus.call('invite.apply', { ...w, operationId, requestedLabel: label, ...profile })
      else await bus.call('invite.join', { ...w, operationId, ...profile })
      if (visible.current) await read()
    } catch {
      await recover(view)
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return (
    <Sheet
      title="家庭邀请"
      headline="加入家庭"
      note={
        <>
          <View>{pending?.intro?.headline || '一起照顾孩子'}</View>
          <View className="hint">{pending?.intro?.note || '小橘子家庭日程'}</View>
        </>
      }
    >
      <View className="sheet">
        {actorPrefix && (
          <View className="hint">
            {actorPrefix}
            {cardActors.find((c) => c.id === session.actorId)?.label}
          </View>
        )}
        {pending && (
          <>
            <View className={general ? 'section' : 'section content-title'}>{general ? '家人怎么称呼你？' : '以' + target + '身份加入'}</View>
            {general ? (
              <SelectionSheet<string>
                title="选择称呼"
                triggerClassName="link choice choose-role"
                trigger={role || '选择称呼'}
                onSelect={(r) => {
                  chooseRole(r)
                  mark(false)
                }}
              >
                {(pick) =>
                  ['爸爸', '妈妈', '爷爷', '奶奶', '外公', '外婆', '其他'].map((r) => (
                    <View key={r} className="person-item" onClick={() => pick(r)}>
                      <Avatar name={r} />
                      {r}
                    </View>
                  ))
                }
              </SelectionSheet>
            ) : (
              <View className="hint">称呼不对？请返回并联系家人。</View>
            )}
            {general && role === '其他' && (
              <Input
                className="family-input"
                placeholder="填写称呼"
                value={custom}
                onInput={(e) => {
                  write(e.detail.value)
                  mark(false)
                }}
                maxlength={-1}
              />
            )}
            {general && missing && (
              <View className="problem" aria-live="polite">
                请填写家人称呼
              </View>
            )}
            <Input
              className="invite-name"
              placeholder="昵称（选填）"
              aria-label="昵称"
              maxlength={20}
              value={name}
              disabled={busy}
              onInput={(e) => enter(e.detail.value)}
            />
            <AvatarEditor
              name={target}
              child={false}
              value={avatar}
              change={photo}
              busy={busy}
              wait={wait}
              application
            />
            {general && <View className="hint">管理员会看到你填写的称呼、昵称和头像。同意后才能加入。</View>}
            <View>加入后，可查看这个家庭所有孩子的日程，一起分工和打卡。</View>
            <View className="hint">有效期至 {deadline(pending.expiresAt)}</View>
          </>
        )}
        {view?.state === 'reviewing' && (
          <>
            <View className="section">等待管理员确认</View>
            <View className="person-label">
              <Avatar value={view.avatar} name={view.requestedLabel} />
              {view.requestedLabel} {view.displayName}
            </View>
            <View className="hint">有效期至 {deadline(view.expiresAt)}</View>
            <View className="link" onClick={read}>
              刷新状态
            </View>
          </>
        )}
        {view?.state === 'accepted' && <View className="section">你已加入这个家庭</View>}
        {view?.state === 'ended' && <View className="hint">申请已结束，请联系家人重新邀请。</View>}
        {message && (
          <View className="problem" onClick={read}>
            {message}
          </View>
        )}
        <View className="dock action-pair">
          <Button className="action secondary" disabled={busy} onClick={home}>
            返回我家
          </Button>
          {view && view.state !== 'ended' && (
            <Button className="action accept-invite" disabled={busy} onClick={accept}>
              {busy
                ? '正在核对'
                : view.state === 'accepted'
                  ? '查看家庭待办'
                  : view.state === 'reviewing'
                    ? '撤回申请'
                    : general
                      ? '申请加入'
                      : '确认加入家庭'}
            </Button>
          )}
        </View>
      </View>
    </Sheet>
  )
}
