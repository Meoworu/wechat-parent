import { useEffect, useRef, useState } from 'react'
import { Button, View, Switch } from '@tarojs/components'
import { useDidShow, useDidHide } from '@tarojs/taro'
import type { Session, Input, IntroPreview, InviteSummary, Roster } from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { ActionIcon } from '../../components/ActionIcon'
import { operationFor } from '../../services/write'
import { bus, inviteDemo } from '../../services'
import { pageScope } from '../../services/session'
import { deadline, privateHint, shareEntry } from '../invite/route'

import { previewInvitation, pendingInvite, type Pending } from '../invite/compat'

export function Invitation({
  session,
  person,
  existing,
  share,
  back,
  reload
}: {
  session: Session
  person?: Roster['caregivers'][number]
  existing?: InviteSummary
  share: ReturnType<typeof shareEntry>
  back: () => void
  reload: () => void
}) {
  const { familyId } = session
  const [preview, setPreview] = useState<IntroPreview>(),
    [showName, toggleName] = useState(false),
    [showKids, toggleKids] = useState(false)
  const [item, set] = useState<Pending | undefined>(existing),
    [path, enable] = useState<string>(),
    [message, warn] = useState(''),
    [busy, wait] = useState(false)
  const [retry, refresh] = useState(0)
  const lock = useRef(false),
    op = useRef(operationFor()),
    scope = useRef(pageScope(session)),
    ref = useRef<string>()
  const id = item?.inviteId ?? person?.invite?.inviteId
  useEffect(
    () => () => {
      scope.current.close()
      share.clear()
    },
    []
  )
  useDidHide(() => {
    share.clear()
    enable(undefined)
  })
  useDidShow(() => refresh((n) => n + 1))
  useEffect(() => {
    let live = true
    async function read() {
      try {
        if (id) {
          const pending = await pendingInvite(bus, familyId, id, person?.caregiverId)
          if (!live) return
          if (!pending) {
            share.clear()
            enable(undefined)
            warn('邀请状态有变化，请返回核对')
            return
          }
          set(pending)
          if (ref.current) {
            share.ready(ref.current)
            enable(share.path(session, 'button'))
          }
        } else {
          const info = await previewInvitation(bus, familyId, person?.caregiverId)
          if (live) setPreview(info)
        }
      } catch {
        if (live) {
          enable(undefined)
          share.clear()
          warn('暂时无法核对，请返回重试')
        }
      }
    }
    void read()
    const timer = id ? setInterval(read, 5000) : undefined
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [id, retry])
  async function change() {
    if (lock.current || (!id && !preview)) return
    lock.current = true
    wait(true)
    warn('')
    try {
      if (!scope.current.current(await bus.call('session.open', {}))) return
      if (id && item) {
        share.clear()
        enable(undefined)
        await bus.call('invite.cancel', {
          familyId,
          inviteId: id,
          expectedVersion: item.version,
          operationId: op.current(['cancel', id, item.version])
        })
        if (scope.current.current(session)) back()
        return
      }
      const intro: Input<'invite.create'>['intro'] = {
        ...(showName ? { profileVersion: preview?.profileVersion } : {}),
        ...(showKids ? { childrenVersion: preview?.childrenVersion } : {})
      }
      const w = {
        familyId,
        operationId: op.current([familyId, person?.caregiverId, intro]),
        ...(showName || showKids ? { intro } : {})
      }
      const card = person
        ? await bus.call('invite.create', {
            ...w,
            caregiverId: person.caregiverId,
            expectedVersion: person.version
          })
        : await bus.call('invite.createGeneral', { ...w, expectedVersion: 0 })
      if (!scope.current.current(session)) return
      ref.current = card.inviteRef
      const pending = await pendingInvite(bus, familyId, card.inviteId, person?.caregiverId)
      if (!scope.current.current(session) || !pending) throw Error()
      set(pending)
    } catch (e) {
      if (!scope.current.current(session)) return
      share.clear()
      enable(undefined)
      const code = (e as { code?: string }).code
      if (code === 'STALE_VERSION') {
        toggleKids(false)
        toggleName(false)
        refresh((n) => n + 1)
        warn('资料有更新，请重新核对')
      } else if (code === 'FORBIDDEN' || code === 'LINK_UNAVAILABLE') {
        ref.current = undefined
        back()
      } else {
        await Promise.allSettled([
          bus.call('invite.manage', { familyId }),
          bus.call('family.roster', { familyId })
        ])
        warn('结果未确认，点原按钮重试')
      }
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return (
    <Sheet
      title="家庭邀请"
      headline="邀请家人"
      note={item?.expiresAt ? '有效期至 ' + deadline(item.expiresAt) : '邀请 24 小时内有效'}
    >
      <View className="sheet">
        {person && <View className="section content-title">邀请{person.label}加入家庭</View>}
        <View>{person ? privateHint : '对方填写资料，你同意后才能加入。每张邀请限一人使用。'}</View>
        {!person && <View className="hint">加入后可查看所有孩子的日程，一起分工和打卡。</View>}
        {preview && (
          <>
            <View className="section">对方打开后会看到</View>
            <View className="intro-sample">
              <View>{showKids ? preview.headline : preview.defaultHeadline}</View>
              <View className="hint">{showName ? preview.note : preview.defaultNote}</View>
            </View>
            {!id && preview.note && (
              <View className="person">
                显示家庭名称
                <Switch
                  className="name-choice"
                  color="#F6A445"
                  checked={showName}
                  disabled={busy}
                  onChange={(e) => toggleName(e.detail.value)}
                />
              </View>
            )}
            {!id && preview.headline && (
              <View className="person">
                显示孩子昵称
                <Switch
                  className="kids-choice"
                  color="#F6A445"
                  checked={showKids}
                  disabled={busy}
                  onChange={(e) => toggleKids(e.detail.value)}
                />
              </View>
            )}
            <View className="hint">收到转发的人也可能看到这些文字。</View>
          </>
        )}
        {inviteDemo.label && <View className="hint">仅本机模拟，不发微信。</View>}
        {item && !path && !ref.current && <View className="hint">分享入口已关闭，可取消后重新邀请。</View>}
        {message && <View className="problem">{message}</View>}
        {item && (
          <View className="link danger cancel-invite" onClick={change}>
            取消邀请
          </View>
        )}
        <View className="dock action-pair">
          <Button
            className="action secondary family-back"
            disabled={busy}
            onClick={() => {
              share.clear()
              back()
            }}
          >
            返回家庭
          </Button>
          {!id && (
            <Button className="action create-invite" disabled={busy || !preview} onClick={change}>
              {busy ? '正在准备' : inviteDemo.label || '生成邀请'}
            </Button>
          )}
          {path && !inviteDemo.recipient && (
            <Button id="family-share" className="action open-invite" openType="share" disabled={busy}>
              <ActionIcon name="share" />
              发给家人
            </Button>
          )}
          {path && inviteDemo.recipient && (
            <Button
              className="action open-invite"
              disabled={busy}
              onClick={() => inviteDemo.open(reload, path)}
            >
              {inviteDemo.recipient}
            </Button>
          )}
        </View>
      </View>
    </Sheet>
  )
}
