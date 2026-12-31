import { ActionIcon } from '../../components/ActionIcon'
import { disclosureClass, DisclosurePanel } from '../../components/Disclosure'
import { useRef, useState } from 'react'
import { Canvas, View } from '@tarojs/components'
import { portraitNames, type Portrait } from '@orange/contracts'
import { Avatar } from '../../components/Avatar'
import { choosePhoto } from '../../services/avatar-photo'
import { portrait } from '../../services/portrait'

const labels: Record<Portrait, string> = {
  dad: '爸爸',
  mom: '妈妈',
  grandpa: '爷爷',
  grandma: '奶奶',
  granddad: '外公',
  granny: '外婆',
  boy: '男孩',
  girl: '女孩',
  kid: '小芽',
  baby: '宝宝',
  uncle: '叔叔',
  aunt: '阿姨',
  friend: '小橘子'
}
export function AvatarEditor({
  application,
  name,
  child,
  value,
  change,
  busy,
  wait
}: {
  application?: boolean
  name: string
  child: boolean
  value?: string | null
  change: (value: string | null) => void
  busy: boolean
  wait: (busy: boolean) => void
}) {
  const [expanded, expand] = useState(false)
  const [problem, warn] = useState('')
  const lock = useRef(false)
  function pick(value: string | null) {
    change(value)
    expand(false)
    warn('')
  }
  async function upload() {
    if (busy || lock.current) return
    lock.current = true
    wait(true)
    warn('')
    try {
      const photo = await choosePhoto()
      if (photo) pick(photo)
    } catch (e) {
      if (!String((e as { errMsg?: string }).errMsg).includes('cancel'))
        warn('没能读取照片，可以重新选择或用默认头像。')
    } finally {
      lock.current = false
      wait(false)
    }
  }
  const current = portrait(name, child, value)
  return (
    <>
      <View className="avatar-tools">
        <View
          className="avatar-preview"
          aria-role="button"
          aria-label={expanded ? '收起头像' : '选择默认头像'}
          onClick={() => !busy && expand(!expanded)}
        >
          <Avatar size="large" name={name} child={child} value={value} />
        </View>
        <View className="avatar-options">
          <View className="link avatar-upload" aria-role="button" onClick={upload}>
            上传照片
            <ActionIcon name="upload" />
          </View>
          <View
            className={'link avatar-defaults ' + disclosureClass(expanded)}
            aria-role="button"
            onClick={() => !busy && expand(!expanded)}
          >
            {expanded ? '收起头像' : '选默认头像'}
          </View>
        </View>
      </View>
      <DisclosurePanel open={expanded}>
        <View className="avatar-grid">
          {portraitNames
            .filter((p) => p !== 'friend')
            .map((p) => (
              <View
                key={p}
                className={'avatar-option' + (p === current ? ' selected' : '')}
                aria-role="button"
                aria-label={labels[p] + (p === current ? '，已选' : '')}
                onClick={() => expanded && !busy && pick(p)}
              >
                <Avatar value={p} size="normal" />
              </View>
            ))}
        </View>
      </DisclosurePanel>
      {value && (
        <View className="link avatar-reset" aria-role="button" onClick={() => !busy && pick(null)}>
          恢复默认头像
        </View>
      )}
      <View className="hint">
        {application
          ? '头像可不填。'
          : __MOCK__
            ? '头像仅保存在本机，家人可见，不随清单分享。'
            : '仅将缩略图保存到家庭名单，家人可见，不随清单分享。'}
      </View>
      {problem && <View className="problem">{problem}</View>}
      <Canvas type="2d" id="avatar-canvas" className="avatar-canvas" />
    </>
  )
}
