import { useContext, useState } from 'react'
import { helpShare } from '../../services/help-share'
import cover from '../../assets/orange.png'
import { privateMenu, safeCard } from '../../services/share'
import { useDidShow, useShareAppMessage, useRouter } from '@tarojs/taro'
import { SessionContext } from '../../services/session'
import { ReviewPage } from './review'
import { Preview } from './preview'
import { Open } from './open'
import { Sheet } from '../../components/Sheet'
import { View } from '@tarojs/components'
import './index.scss'

export default function HelpPage() {
  const { session } = useContext(SessionContext)
  const { id, family, mode, ref, request } = useRouter().params
  const [link, activate] = useState<{ ref: string; actor: string }>()
  const actor = session && [session.actorId, session.familyId, session.membershipGeneration].join('_')
  useDidShow(privateMenu)
  useShareAppMessage((event) => {
    if (!link || link.actor !== actor || event.from !== 'button' || __MOCK__) return safeCard
    return { title: '请帮个忙 · 只办这一次', imageUrl: cover, path: helpShare(event.from, link.ref) }
  })
  if (ref)
    return <Open key={ref + (session?.actorId ?? '') + (session?.membershipGeneration ?? '')} token={ref} />
  if (session && session.familyId === family && id) {
    const target = { familyId: session.familyId, taskId: id }
    if (mode === 'review' && request)
      return (
        <ReviewPage
          key={session.actorId + session.membershipGeneration}
          target={target}
          requestId={request}
        />
      )
    if (mode === 'preview')
      return <Preview key={actor} activated={(ref) => activate({ ref, actor: actor! })} target={target} />
  }
  return (
    <Sheet title="请人帮忙">
      <View className="sheet hint">{session ? '这次帮忙暂时无法打开' : '正在核对…'}</View>
    </Sheet>
  )
}
