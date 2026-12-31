import { privateMenu, safeCard } from '../../services/share'
import { inviteCard } from '../../services/collaboration'
import { familyName, saveOwnProfile } from '../../services/roster'
import { ActionIcon } from '../../components/ActionIcon'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Avatar, Face } from '../../components/Avatar'
import { AvatarEditor } from './AvatarEditor'
import { Profile } from './Profile'
import { ReviewApplication } from './ReviewApplication'
import { deadline, shareEntry } from '../invite/route'
import type { InviteManagement, InviteSummary } from '@orange/contracts'
import { IdentitySheet } from './IdentitySheet'
import type { IdentityView } from '@orange/contracts'
import { SessionContext, checkMembership, scopeKey } from '../../services/session'
import { Invitation } from './invitation'
import Taro, { useDidShow, useDidHide, useShareAppMessage } from '@tarojs/taro'
import { Button, Input, View } from '@tarojs/components'
import { CommandError, type Roster } from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { bus, inviteDemo } from '../../services'
import { newId, selectHome } from '../../services/write'
import './index.scss'

type Entry = {
  id?: string
  name: string
  avatar?: string | null
  version: number
  child: boolean
  bound?: boolean
  self?: boolean
  displayName?: string
}
const titles = ['爸爸', '妈妈', '爷爷', '奶奶', '外公', '外婆']

export default function FamilyPage() {
  const { session, error, reload, directory, refreshDirectory } = useContext(SessionContext)
  const [identity, setIdentity] = useState<IdentityView>()
  const [roster, show] = useState<Roster>()
  const [inviting, invite] = useState<Roster['caregivers'][number] | 'general'>()
  const [managed, manage] = useState<InviteManagement>(),
    [opened, inspect] = useState<InviteSummary>(),
    [profile, configure] = useState(false)
  const family = directory?.find((d) => d.familyId === session?.familyId)
  const share = useMemo(() => session && shareEntry(session), [session])
  const active = useRef(session)
  active.current = session
  useShareAppMessage((event) =>
    session?.role === 'owner' && inviting && (event.target as { id?: string })?.id === 'family-share'
      ? inviteCard(share?.path(active.current, event.from ?? ''))
      : safeCard
  )
  function back() {
    share?.clear()
    invite(undefined)
    inspect(undefined)
    configure(false)
    refreshDirectory?.()
    retry((v) => v + 1)
  }
  const visible = useRef(true)
  useDidShow(() => {
    privateMenu()
    visible.current = true
    retry((v) => v + 1)
  })
  useDidHide(() => {
    visible.current = false
  })
  const [entry, edit] = useState<Entry>()
  const [message, warn] = useState('')
  const [attempt, retry] = useState(0)
  const [busy, wait] = useState(false)
  const op = useRef({ key: '', id: '' })
  const owner = session?.role === 'owner'
  const familyId = session?.familyId
  const editing = !!(entry || inviting || opened || profile)
  useEffect(() => {
    if (!familyId || !editing) return
    let stopped = false,
      checking = false
    const current = () => !stopped && visible.current && active.current === session
    const verify = async () => {
      if (!current() || checking) return
      checking = true
      try {
        await checkMembership(bus, familyId, current, () => {
          share?.clear()
          reload()
        })
      } finally {
        checking = false
      }
    }
    void verify()
    const timer = setInterval(verify, 3000)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [editing, session, familyId, attempt, share, reload])
  const bound = roster?.caregivers.some((c) => c.memberRef === session?.actorId)
  useEffect(() => {
    if (!familyId) return
    let active = true
    let seq = 0,
      loading = false
    function refresh(id: string) {
      if (!visible.current || loading) return
      loading = true
      const n = ++seq
      Promise.all([
        bus.call('family.roster', { familyId: id }),
        bus.call('family.identity', { familyId: id }).catch((e) => {
          if (e.code === 'UNAVAILABLE' || e.code === 'INVALID_INPUT') return undefined
          throw e
        }),
        owner
          ? bus.call('invite.manage', { familyId: id }).catch((e) => {
              if (e.code === 'UNAVAILABLE' || e.code === 'INVALID_INPUT') return undefined
              throw e
            })
          : undefined
      ])
        .then(
          ([data, status, invites]) => {
            if (active && n === seq) {
              manage((old) => (JSON.stringify(old) === JSON.stringify(invites) ? old : invites))
              setIdentity((old) => (JSON.stringify(old) === JSON.stringify(status) ? old : status))
              show((old) => (JSON.stringify(old) === JSON.stringify(data) ? old : data))
              warn('')
            }
          },
          (e) => {
            if (active && n === seq) {
              if (e.code === 'FORBIDDEN') {
                show(undefined)
                manage(undefined)
                inspect(undefined)
                configure(false)
                share?.clear()
                edit(undefined)
                invite(undefined)
                reload()
              }
              warn('名单加载失败')
            }
          }
        )
        .finally(() => {
          loading = false
        })
    }
    if (entry || inviting || opened || profile || busy) return
    refresh(familyId)
    const timer = setInterval(() => refresh(familyId), 3000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [session, attempt, entry, inviting, opened, profile, busy])
  useEffect(() => {
    show(undefined)
    manage(undefined)
    inspect(undefined)
    configure(false)
    setIdentity(undefined)
    edit(undefined)
    invite(undefined)
  }, [session])
  async function select(id: string) {
    if (busy || id === familyId) return
    wait(true)
    try {
      await selectHome(bus, id)
      reload()
      await Taro.reLaunch({ url: '/pages/home/index' })
    } catch {
      warn('切换失败')
    } finally {
      wait(false)
    }
  }

  function open(next?: Entry) {
    if (busy || (!owner && next && !next.self)) return
    warn('')
    edit(next)
    op.current = { key: '', id: '' }
    Taro.pageScrollTo({ scrollTop: 0, duration: 0 })
  }
  async function submit(action: 'save' | 'bind' | 'remove') {
    if (!familyId || !entry || busy || active.current !== session) return
    const { id, child, version, avatar } = entry
    const name = entry.name.trim()
    if (action === 'save' && !name) {
      warn(child ? '请填写孩子昵称' : '请填写家人称呼')
      return
    }
    if (action !== 'save') {
      const result = await Taro.showModal(
        action === 'remove'
          ? {
              title: '确定删除这位' + (child ? '孩子' : '家人') + '吗？',
              content: entry.bound
                ? '对方将立即失去家庭访问权，未发出的微信提醒、相关分工和记忆会清除。待办和打卡保留，已添加的日历请本人自行清理。'
                : '相关待办将不再关联这位' +
                  (child ? '孩子' : '家人') +
                  '，相关分工记忆和规则会清除，待办和打卡进度都会保留。',
              confirmColor: '#A13828',
              confirmText: '删除'
            }
          : {
              title: '这是我',
              content: '将当前称呼绑定到本人。绑定后可以改名，不能直接删除管理员称呼。',
              confirmText: '绑定'
            }
      )
      if (!result.confirm || active.current !== session) return
    }
    wait(true)
    const key = JSON.stringify([action, entry])
    if (op.current.key !== key) op.current = { key, id: newId() }
    const input = { familyId, operationId: op.current.id, expectedVersion: version }
    try {
      let next: Roster
      if (id && entry.self && action === 'save') {
        const original = roster?.caregivers.find((c) => c.caregiverId === id)
        if (owner && original && original.label !== name) {
          next = await bus.call('caregiver.save', { ...input, caregiverId: id, label: name })
          const latest = next.caregivers.find((c) => c.caregiverId === id)!
          if ((entry.displayName ?? '') !== (original.displayName ?? '') || avatar !== original.avatar) {
            edit({ ...entry, version: latest.version })
            show(next)
            warn('称呼已保存，确认后再保存个人资料')
            return
          }
        } else
          next = await saveOwnProfile(
            bus,
            {
              ...input,
              caregiverId: id,
              displayName: entry.displayName?.trim() || null,
              avatar: avatar ?? null
            },
            !!identity
          )
      } else if (action === 'remove' && id) {
        next = child
          ? await bus.call('child.remove', { ...input, childId: id })
          : entry.bound
            ? await bus.call('member.remove', { ...input, caregiverId: id })
            : await bus.call('caregiver.remove', { ...input, caregiverId: id })
      } else if (action === 'bind' && id)
        next = await bus.call('caregiver.bindSelf', { ...input, caregiverId: id })
      else
        next = child
          ? await bus.call('child.save', { ...input, childId: id, nickname: name, avatar })
          : await bus.call('caregiver.save', {
              ...input,
              caregiverId: id,
              label: name,
              ...(entry.bound ? {} : { avatar })
            })
      if (active.current !== session) return
      show(next)
      op.current = { key: '', id: '' }
      warn('')
      edit(undefined)
    } catch (e) {
      if (active.current !== session) return
      if (e instanceof CommandError && e.code === 'CHECK_STATUS') {
        warn('还没确认结果，请再次点原操作核对。')
        return
      }
      if (e instanceof CommandError && e.code === 'FORBIDDEN') {
        show(undefined)
        edit(undefined)
        reload()
        warn('请重新查看家庭名单')
        return
      }
      warn(
        e instanceof CommandError && e.code === 'STALE_VERSION'
          ? '名单有更新，请返回后重新打开'
          : '没保存成功，请再试一次'
      )
    } finally {
      wait(false)
    }
  }
  if (session && owner && family && profile)
    return (
      <Profile
        session={session}
        profile={{ version: family.profileVersion, name: family.name, avatar: family.avatar }}
        back={back}
      />
    )
  if (session && owner && opened?.state === 'reviewing')
    return <ReviewApplication session={session} inviteId={opened.inviteId} back={back} />
  if (inviting && session && owner && share)
    return (
      <Invitation
        share={share}
        existing={opened}
        person={inviting === 'general' ? undefined : inviting}
        session={session}
        reload={reload}
        back={back}
      />
    )
  if (entry && (owner || entry.self)) {
    const { id, child } = entry
    const label = child ? '孩子' : '家人'
    const original = roster?.caregivers.find((c) => c.caregiverId === id)
    const changed =
      original && (original.avatar !== (entry.avatar ?? undefined) || original.label !== entry.name.trim())
    return (
      <Sheet title="我的家庭">
        <View className="sheet">
          <View className="section content-title">
            {owner ? (id ? '修改' : '添加') + label : '我的资料 · ' + entry.name}
          </View>
          {entry.self && identity && (
            <Input
              className="family-input display-name"
              value={entry.displayName ?? ''}
              placeholder="昵称（选填）"
              aria-label="我的昵称"
              maxlength={20}
              disabled={busy}
              onInput={(e) => edit({ ...entry, displayName: e.detail.value })}
            />
          )}
          {(!entry.bound || entry.self) && (
            <AvatarEditor
              name={entry.name}
              child={child}
              value={entry.avatar}
              busy={busy}
              wait={wait}
              change={(avatar) => edit((current) => (current === entry ? { ...entry, avatar } : current))}
            />
          )}
          {owner && (
            <Input
              className="family-input"
              value={entry.name}
              disabled={busy}
              maxlength={-1}
              placeholder={child ? '填写孩子昵称' : '填写称呼，如舅舅'}
              aria-label={child ? '孩子昵称' : '家人称呼'}
              onInput={(e) => {
                edit({ ...entry, name: e.detail.value })
                warn('')
              }}
            />
          )}
          {owner && !child && (
            <>
              <View className="kin">
                {titles
                  .filter((label) => !roster?.caregivers.some((c) => c.label === label))
                  .map((label) => (
                    <View
                      className="link"
                      key={label}
                      onClick={() => {
                        if (!busy) edit({ ...entry, name: label })
                      }}
                    >
                      <Avatar name={label} size="tiny" />
                      {label}
                    </View>
                  ))}
              </View>
              <View className="hint">
                {entry.bound
                  ? entry.self
                    ? '已绑定本人，可以修改称呼。'
                    : '家人已加入，可以一起分工和打卡。'
                  : '登记称呼就能分工，不会发送邀请。'}
              </View>
              {id &&
                !entry.bound &&
                !bound &&
                (changed ? (
                  <View className="hint">想绑定本人？保存后再点这个称呼。</View>
                ) : (
                  <View className="link" onClick={() => submit('bind')}>
                    这是我
                  </View>
                ))}
            </>
          )}
          {id && !entry.self && (
            <View
              className="link danger remove-person"
              aria-role="button"
              aria-label={'删除' + entry.name}
              onClick={() => submit('remove')}
            >
              删除{label}
            </View>
          )}
          <View className="dock">
            {message && <View className="problem">{message}</View>}
            <View className="action-pair">
              <Button className="action secondary" disabled={busy} onClick={() => open()}>
                取消
              </Button>
              <Button className="action" disabled={busy} onClick={() => submit('save')}>
                保存
              </Button>
            </View>
          </View>
        </View>
      </Sheet>
    )
  }
  return (
    <Sheet
      title="我的家庭"
      headline="我的家庭"
      note={roster?.children.length === 1 ? '一起照顾' + roster.children[0].nickname : '一起照顾孩子'}
    >
      <View className="sheet">
        {family && (
          <View className="family-current">
            {family.avatar && <Avatar value={family.avatar} size="normal" />}
            {family.name && <View className="family-current-name">{family.name}</View>}
            {owner && (
              <View
                className="link profile-edit"
                aria-role="button"
                aria-label="编辑家庭资料"
                onClick={() => configure(true)}
              >
                家庭资料
                <ActionIcon name="edit" />
              </View>
            )}
          </View>
        )}
        {(message || error) && (
          <View
            className="inline-error"
            onClick={() => {
              warn('')
              if (error) reload()
              else retry(attempt + 1)
            }}
          >
            名单暂时无法打开，点此重试
          </View>
        )}
        {session && session.familyIds.length > 1 && (
          <>
            <View className="section">切换家庭</View>
            {session.familyIds.map((id) => (
              <View
                key={id}
                className={id === familyId ? 'link' : 'link choice switch-family'}
                onClick={() => select(id)}
              >
                <Avatar value={directory?.find((d) => d.familyId === id)?.avatar} />
                {familyName(session!, id, directory)}
                {id === familyId ? ' · 当前家庭' : ''}
              </View>
            ))}
          </>
        )}
        {roster && session && (
          <>
            {owner && !bound && identity && (
              <IdentitySheet
                key={scopeKey(session)}
                session={session}
                status={identity}
                roster={roster}
                refresh={() => retry((v) => v + 1)}
                saved={show}
              />
            )}
            <View className="section">孩子</View>
            {roster.children.map((c) => (
              <View
                key={c.childId}
                className="person"
                aria-role={owner ? 'button' : undefined}
                aria-label={owner ? '修改' + c.nickname : undefined}
                onClick={() =>
                  open({ child: true, id: c.childId, name: c.nickname, avatar: c.avatar, version: c.version })
                }
              >
                <View className="person-label">
                  <Face person={c} size="normal" />
                  <View>{c.nickname}</View>
                </View>
                {owner && <ActionIcon name="edit" />}
              </View>
            ))}
            {!roster.children.length && <View className="hint">还没有登记孩子，也可以直接使用待办。</View>}
            {owner && (
              <View className="link" onClick={() => open({ child: true, name: '', version: 0 })}>
                <ActionIcon name="add" />
                添加孩子
              </View>
            )}
            <View className="section">家人</View>
            {roster.caregivers.map((c) => (
              <View key={c.caregiverId} className="person">
                <View
                  className="person-main"
                  aria-role="button"
                  aria-label={
                    (c.invite ? '管理邀请' : owner || c.memberRef === session.actorId ? '编辑' : '') + c.label
                  }
                  onClick={() => {
                    if (c.invite && owner) {
                      invite(c)
                      return
                    }
                    open({
                      child: false,
                      id: c.caregiverId,
                      name: c.label,
                      displayName: c.displayName,
                      avatar: c.avatar,
                      version: c.version,
                      bound: !!c.memberRef,
                      self: c.memberRef === session.actorId
                    })
                  }}
                >
                  <View className="person-label">
                    <Face person={c} size="normal" />
                    <View>
                      {c.label}
                      {c.displayName && c.displayName !== c.label ? '（' + c.displayName + '）' : ''}
                    </View>
                    {!c.invite && (owner || c.memberRef === session.actorId) && <ActionIcon name="edit" />}
                  </View>
                  <View className="person-state">
                    {c.memberRef
                      ? c.memberRef === session.actorId
                        ? owner
                          ? '我 · 管理员'
                          : '我 · 已加入'
                        : '已加入'
                      : c.invite
                        ? '待接受'
                        : '仅分工'}
                  </View>
                </View>
                {owner && !c.memberRef && (
                  <View
                    className="link invite-link"
                    aria-role="button"
                    onClick={() => {
                      invite(c)
                      Taro.pageScrollTo({ scrollTop: 0, duration: 0 })
                    }}
                  >
                    {!c.invite && <ActionIcon name="invite" />}
                    {c.invite ? '管理邀请' : inviteDemo.label || '微信邀请'}
                  </View>
                )}
              </View>
            ))}
            {owner && managed && (
              <>
                <View className="link general-invite" onClick={() => invite('general')}>
                  <ActionIcon name="invite" />
                  邀请家人
                </View>
                {!!managed.items.length && (
                  <View className="section">邀请管理 · {managed.reviewing} 待确认</View>
                )}
                {managed.items.map((item, i) => (
                  <View
                    key={item.inviteId}
                    className="link choice manage-invite"
                    onClick={() => {
                      inspect(item)
                      if (item.state === 'pending')
                        invite(roster.caregivers.find((c) => c.caregiverId === item.caregiverId) ?? 'general')
                    }}
                  >
                    {item.state === 'reviewing'
                      ? '待确认'
                      : item.mode === 'general'
                        ? '邀请家人 ' + (i + 1)
                        : roster.caregivers.find((c) => c.caregiverId === item.caregiverId)?.label +
                          ' · 待接受'}{' '}
                    · {deadline(item.expiresAt)} 到期
                  </View>
                ))}
              </>
            )}
            {owner && (
              <View className="link add-person" onClick={() => open({ child: false, name: '', version: 0 })}>
                <ActionIcon name="add" />
                添加家人
              </View>
            )}
            <View className="hint">
              {owner
                ? '点称呼可以修改。仅分工的家人不会收到通知。'
                : '点自己的称呼可改昵称和头像。家庭管理员可以修改名单。'}
            </View>
            <View className="section">小橘子</View>
            <View
              className="link choice memory-link"
              aria-role="button"
              onClick={() => Taro.navigateTo({ url: '/pages/family/memory' })}
            >
              分工记忆与纠正
            </View>
            <View
              className="link choice policy-link"
              aria-role="button"
              onClick={() => Taro.navigateTo({ url: '/pages/family/policy' })}
            >
              分工设置与我的时段
            </View>
          </>
        )}
      </View>
    </Sheet>
  )
}
