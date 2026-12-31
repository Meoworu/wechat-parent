import { useRef, useState } from 'react'
import { Button, Input, View } from '@tarojs/components'
import type { FamilyProfile, Session } from '@orange/contracts'
import { operationFor } from '../../services/write'
import { bus } from '../../services'
import { Sheet } from '../../components/Sheet'
import { AvatarEditor } from './AvatarEditor'

export function Profile({
  session,
  profile,
  back
}: {
  session: Session
  profile: FamilyProfile
  back: () => void
}) {
  const [name, enter] = useState(profile.name ?? ''),
    [avatar, set] = useState<string | null | undefined>(profile.avatar)
  const [version, update] = useState(profile.version),
    [busy, wait] = useState(false),
    [message, warn] = useState('')
  const lock = useRef(false),
    op = useRef(operationFor())
  async function save(reset = false) {
    if (lock.current || busy) return
    if (!reset && !name.trim() && (name || profile.name)) {
      warn('请填写家名，或选择恢复默认')
      return
    }
    lock.current = true
    wait(true)
    const familyId = session.familyId
    const data = {
      familyId,
      name: reset ? null : name.trim() || null,
      avatar: reset ? null : (avatar ?? null),
      expectedVersion: version
    }
    try {
      await bus.call('family.saveProfile', { ...data, operationId: op.current(data) })
      back()
    } catch {
      try {
        const fresh = await bus.call('family.profile', { familyId })
        if ((fresh.name ?? null) === data.name && (fresh.avatar ?? null) === data.avatar) {
          back()
          return
        }
        if (fresh.version !== version) {
          update(fresh.version)
          warn('资料已变更，当前为「' + (fresh.name || '我的家庭') + '」。请核对后再保存。')
          return
        }
      } catch {}
      warn('暂时无法核对，请重试')
    } finally {
      wait(false)
      lock.current = false
    }
  }
  return (
    <Sheet title="家庭资料">
      <View className="sheet">
        <View className="section">家庭名称</View>
        <Input
          className="family-input profile-name"
          value={name}
          disabled={busy}
          maxlength={-1}
          placeholder="例如幸福之家"
          onInput={(e) => enter(e.detail.value)}
        />
        <AvatarEditor name="" child={false} value={avatar} change={set} busy={busy} wait={wait} />
        <View className="link" onClick={() => save(true)}>
          恢复默认家名和头像
        </View>
        {message && <View className="problem">{message}</View>}
        <View className="dock action-pair">
          <Button className="action secondary" disabled={busy} onClick={back}>
            取消
          </Button>
          <Button className="action profile-save" disabled={busy} onClick={() => save()}>
            保存
          </Button>
        </View>
      </View>
    </Sheet>
  )
}
