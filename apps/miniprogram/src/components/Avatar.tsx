import { useState } from 'react'
import { Image, View } from '@tarojs/components'
import { portraitNames, type AvatarValue, type Caregiver, type Child } from '@orange/contracts'
import { portrait } from '../services/portrait'

type Props = {
  name?: string
  child?: boolean
  value?: AvatarValue | null
  size?: 'tiny' | 'small' | 'normal' | 'large'
}
export function Avatar({ name = '', child = false, value, size = 'small' }: Props) {
  const [failed, setFailed] = useState<string>()
  const src = portrait(name, child, failed === value ? null : value)
  const base = 'avatar avatar-' + size
  if (src.startsWith('data:image/jpeg;base64,'))
    return <Image className={base} aria-hidden src={src} mode="aspectFill" onError={() => setFailed(src)} />
  const i = portraitNames.findIndex((p) => p === src)
  if (i < 0 || src === 'friend') return <View className={base + ' avatar-friend'} />
  return (
    <View
      className={base + ' avatar-art'}
      style={{
        backgroundPosition: ((i % 4) * 100) / 3 + '% ' + Math.floor(i / 4) * 50 + '%'
      }}
    />
  )
}

export function Face({ person, size }: { person?: Child | Caregiver; size?: Props['size'] }) {
  if (!person) return null
  return 'nickname' in person ? (
    <Avatar child name={person.nickname} value={person.avatar} size={size} />
  ) : (
    <Avatar name={person.label} value={person.avatar} size={size} />
  )
}
