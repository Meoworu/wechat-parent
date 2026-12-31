import { useState, useEffect, useRef } from 'react'
import { useDidShow, useDidHide } from '@tarojs/taro'
import { Button, Input, View } from '@tarojs/components'
import type { Session, InviteManagement, Input as Args, Roster } from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { Avatar, Face } from '../../components/Avatar'
import { SelectionSheet } from '../../components/SelectionSheet'
import { bus } from '../../services'
import { operationFor } from '../../services/write'
import { deadline } from '../invite/route'
import { pageScope } from '../../services/session'

type Decision = Args<'invite.decide'>['decision']
export function ReviewApplication({
  inviteId,
  session,
  back
}: {
  inviteId: string
  session: Session
  back: () => void
}) {
  const { familyId } = session
  const [info, set] = useState<InviteManagement['detail']>(),
    [people, list] = useState<Roster['caregivers']>([])
  const [choice, select] = useState(''),
    [label, change] = useState(''),
    [message, warn] = useState(''),
    [busy, wait] = useState(false)
  const seq = useRef(0),
    lock = useRef(false),
    scope = useRef(pageScope(session)),
    op = useRef(operationFor())
  const matches = people.filter((c) => c.label === info?.requestedLabel)
  async function read() {
    const n = ++seq.current
    try {
      const [{ detail }, r] = await Promise.all([
        bus.call('invite.manage', { familyId, inviteId }),
        bus.call('family.roster', { familyId })
      ])
      if (n !== seq.current) return
      if (detail?.state !== 'reviewing') {
        back()
        return
      }
      set(detail)
      list(r.caregivers)
      select('')
    } catch {
      if (n === seq.current) {
        set(undefined)
        list([])
        warn('暂时无法核对，请重试')
      }
    }
  }
  useEffect(() => {
    void read()
    return () => {
      seq.current++
      scope.current.close()
    }
  }, [])
  useDidHide(() => {
    seq.current++
    set(undefined)
    list([])
    select('')
  })
  useDidShow(() => {
    void read()
  })
  async function decide(reject: boolean) {
    if (lock.current || !info?.requestedLabel) return
    const person = matches.find((c) => c.caregiverId === choice)
    const name = matches.length ? label.trim() : info.requestedLabel
    if (!reject && !person && (!name || people.some((c) => c.label === name))) {
      warn('请用不同的称呼区分家人')
      return
    }
    const decision: Decision = reject
      ? { kind: 'reject' }
      : person
        ? { kind: 'link', caregiverId: person.caregiverId, caregiverVersion: person.version }
        : { kind: 'create', label: name }
    lock.current = true
    wait(true)
    try {
      if (!scope.current.current(await bus.call('session.open', {}))) return
      await bus.call('invite.decide', {
        familyId,
        inviteId,
        expectedVersion: info.version,
        operationId: op.current([decision, info.version]),
        decision
      })
      if (scope.current.current(session)) back()
    } catch {
      if (scope.current.current(session)) {
        warn('请核对最新名单，再做选择')
        await read()
      }
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return (
    <Sheet
      title="邀请管理"
      headline="核对加入申请"
      note={info?.expiresAt ? '有效期至 ' + deadline(info.expiresAt) : ''}
    >
      <View className="sheet">
        {info && (
          <>
            <View className="person-label">
              <Avatar size="large" name={info.requestedLabel} value={info.avatar} />
              {info.requestedLabel} {info.displayName}
            </View>
            <View className="hint">同意后，对方可查看所有孩子的日程。请先确认是本人。</View>
            {!!matches.length && (
              <>
                <SelectionSheet<string>
                  title="已有同名称呼"
                  triggerClassName="link choice application-choice"
                  trigger={
                    choice === 'new'
                      ? '新增家人'
                      : choice
                        ? '关联已有家人 · ' + (matches.findIndex((c) => c.caregiverId === choice) + 1)
                        : '选择如何加入'
                  }
                  onSelect={select}
                >
                  {(choose) => (
                    <>
                      {matches.map((c, i) => (
                        <View
                          className="person-item"
                          key={c.caregiverId}
                          onClick={() => {
                            if (!c.invite && !c.memberRef) choose(c.caregiverId)
                          }}
                        >
                          <Face person={c} />
                          {c.invite ? '待接受' : c.memberRef ? '已加入' : '关联已有家人'} · {c.label} {i + 1}{' '}
                          {c.displayName}
                        </View>
                      ))}
                      <View className="person-item" onClick={() => choose('new')}>
                        新增家人
                      </View>
                    </>
                  )}
                </SelectionSheet>
                {choice === 'new' && (
                  <Input
                    className="family-input"
                    value={label}
                    placeholder="填写不同的称呼"
                    onInput={(e) => change(e.detail.value)}
                  />
                )}
                {choice && choice !== 'new' && <View className="hint">沿用这位家人的分工与打卡进度。</View>}
              </>
            )}
            <View className="link danger reject-application" onClick={() => decide(true)}>
              拒绝申请
            </View>
          </>
        )}
        {message && (
          <View className="problem" onClick={read}>
            {message}
          </View>
        )}
        <View className="dock action-pair">
          <Button className="action secondary" disabled={busy} onClick={back}>
            返回家庭
          </Button>
          <Button
            className="action approve-application"
            disabled={busy || !info || (!!matches.length && !choice)}
            onClick={() => decide(false)}
          >
            同意加入
          </Button>
        </View>
      </View>
    </Sheet>
  )
}
