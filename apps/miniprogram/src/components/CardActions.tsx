import { Button, View } from '@tarojs/components'
import { buttons, type Status } from '../services/chat/actions'
import type { ChatCard } from '../services/chat/card'

export function CardActions({
  card,
  status,
  disabled,
  join,
  outside,
  ended
}: {
  card: ChatCard
  status: Status
  disabled: boolean
  join: () => void
  outside?: () => void
  ended?: boolean
}) {
  const items = buttons(card, status, Boolean(outside && !ended))
  if (items[1] && card.bindings.activityId) items[1].label = '查看邀请'
  if (items[1] && card.bindings.requestId) items[1].label = '查看帮忙'
  if (!items.length) return null
  return (
    <View className={'chat-actions' + (items.length > 1 ? ' action-pair' : '')}>
      {items.map((item, i) => (
        <Button
          key={i}
          className={'action ' + (i ? 'chat-outside' : 'chat-join' + (items.length > 1 ? ' secondary' : ''))}
          disabled={disabled || item.disabled}
          aria-label={card.title + '，' + item.label}
          onClick={disabled || item.disabled ? undefined : i ? outside : join}
        >
          {item.label}
        </Button>
      ))}
    </View>
  )
}
