import { useEffect, useRef, useState } from 'react'
import Taro from '@tarojs/taro'
import { View, Button, Input } from '@tarojs/components'
import type { Session, IdentityView, Roster } from '@orange/contracts'
import { SelectionSheet } from '../../components/SelectionSheet'
import { Avatar, Face } from '../../components/Avatar'
import { bus } from '../../services'
import { pageScope, scopeKey } from '../../services/session'
import { newId, operationFor } from '../../services/write'

const roles = ['爸爸', '妈妈', '爷爷', '奶奶', '外公', '外婆', '其他']
const dismissed = new Set<string>()
export function IdentitySheet({
  session,
  status,
  roster,
  refresh,
  saved
}: {
  session: Session
  status: IdentityView
  roster: Roster
  refresh: () => void
  saved: (r: Roster) => void
}) {
  const { familyId } = session
  const key = 'orange:skip:' + scopeKey(session)
  const [visible, open] = useState(false),
    [custom, other] = useState(false),
    [name, change] = useState('')
  const [target, pick] = useState(''),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const lock = useRef(false),
    op = useRef(operationFor()),
    scope = useRef(pageScope(session))
  const label = name.trim(),
    matches = roster.caregivers.filter((c) => c.label === label)
  const selected = matches.length === 1 ? matches[0] : matches.find((c) => c.caregiverId === target)
  const unavailable = selected?.memberRef || selected?.invite
  const reset = () => {
    pick('')
    change('')
    other(false)
    warn('')
  }
  async function skip() {
    open(false)
    dismissed.add(key)
    if (status.state !== 'prompt') return
    let operationId = newId()
    try {
      operationId = Taro.getStorageSync(key) || operationId
      Taro.setStorageSync(key, operationId)
    } catch {}
    try {
      if (!scope.current.current(await bus.call('session.open', {}))) return
      await bus.call('family.skipIdentity', {
        familyId,
        operationId,
        expectedVersion: status.membershipVersion
      })
      Taro.removeStorageSync(key)
      if (scope.current.current(session)) refresh()
    } catch {}
  }
  useEffect(() => {
    const page = scope.current
    const check = () => {
      if (status.state !== 'prompt') return
      let pending = false
      try {
        pending = !!Taro.getStorageSync(key)
      } catch {}
      if (pending || dismissed.has(key)) void skip()
      else open(true)
    }
    check()
    const online = ({ isConnected }: { isConnected: boolean }) => {
      if (isConnected && dismissed.has(key)) void skip()
    }
    Taro.onNetworkStatusChange(online)
    return () => {
      page.close()
      Taro.offNetworkStatusChange(online)
    }
  }, [])
  async function bind() {
    if (lock.current || !label || unavailable || (matches.length && !selected)) return
    lock.current = true
    wait(true)
    try {
      if (!scope.current.current(await bus.call('session.open', {}))) return
      const request = selected
        ? { caregiverId: selected.caregiverId, expectedVersion: selected.version }
        : { label, expectedVersion: 0 }
      const w = { familyId, operationId: op.current(request), expectedVersion: request.expectedVersion }
      const r = selected
        ? await bus.call('caregiver.bindSelf', { ...w, caregiverId: selected.caregiverId })
        : await bus.call('caregiver.createSelf', { ...w, label })
      if (scope.current.current(session)) {
        open(false)
        saved(r)
        refresh()
      }
    } catch {
      if (scope.current.current(session)) {
        pick('')
        warn('请核对最新名单，再试一次')
        refresh()
      }
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return (
    <>
      <View className="link identity-open" onClick={() => open(true)}>
        设置我的身份
      </View>
      <SelectionSheet
        title="怎么称呼你？"
        visible={visible}
        trigger={null}
        onClosed={reset}
        onSelect={() => {}}
        onDismiss={() => {
          if (!lock.current) void skip()
        }}
      >
        {() => (
          <>
            <View className="identity-roles">
              {roles.map((role) => (
                <View
                  key={role}
                  aria-role="button"
                  className={
                    'identity-role' +
                    ((role === name && !custom) || (custom && role === '其他') ? ' selected' : '')
                  }
                  onClick={() => {
                    if (!busy) {
                      reset()
                      other(role === '其他')
                      change(role === '其他' ? '' : role)
                    }
                  }}
                >
                  <Avatar size="small" name={role} />
                  {role}
                </View>
              ))}
            </View>
            {custom && (
              <Input
                className="family-input"
                aria-label="我的称呼"
                placeholder="例如小姨"
                value={name}
                disabled={busy}
                maxlength={-1}
                onInput={(e) => {
                  change(e.detail.value)
                  pick('')
                }}
              />
            )}
            {matches.length > 1 && (
              <>
                <View className="hint">请选择本人。分不清时，先返回改好称呼。</View>
                {matches.map((c, i) => (
                  <View key={c.caregiverId} className="person-item" onClick={() => pick(c.caregiverId)}>
                    <Face person={c} />
                    {c.label} {i + 1} {c.displayName} {c.memberRef ? '已加入' : c.invite ? '待接受' : ''}
                    {target === c.caregiverId ? ' ✓' : ''}
                  </View>
                ))}
              </>
            )}
            {label && (
              <View className="hint">
                {unavailable
                  ? '这个称呼已加入或正在邀请'
                  : selected
                    ? '沿用已有分工 · ' + label
                    : matches.length
                      ? ''
                      : '新增家人 · ' + label}
              </View>
            )}
            {error && <View className="problem">{error}</View>}
            <View className="action-pair">
              <Button className="action secondary identity-skip" disabled={busy} onClick={skip}>
                暂时跳过
              </Button>
              <Button
                className="action identity-bind"
                disabled={busy || !label || !!unavailable || (!!matches.length && !selected)}
                onClick={bind}
              >
                确认是我
              </Button>
            </View>
          </>
        )}
      </SelectionSheet>
    </>
  )
}
