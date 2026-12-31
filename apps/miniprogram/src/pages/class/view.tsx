import { useContext } from 'react'
import { SessionContext } from '../../services/session'
import { Avatar } from '../../components/Avatar'
import { SelectionSheet } from '../../components/SelectionSheet'
import { familyName } from '../../services/roster'
import { Button, Picker, View } from '@tarojs/components'
import type { Output, Session } from '@orange/contracts'
import { PublicItems } from '../../components/PublicItems'
import { Sheet } from '../../components/Sheet'
import { actorPrefix, cardActors } from '../../services'

export function ClassView({
  family,
  changeFamily,
  plans,
  card,
  info,
  actor,
  failed,
  busy,
  retry,
  home,
  claim,
  select
}: {
  family?: Session
  changeFamily(index: number): void
  plans?: import('react').ReactNode
  card?: Output<'class.open'>
  info?: Output<'class.claimInfo'>
  actor?: string
  failed: boolean
  busy: boolean
  retry(): void
  home(): void
  claim(): void
  select(index: number): void
}) {
  const { directory } = useContext(SessionContext)
  return (
    <Sheet title="班级清单" headline="老师的通知" note={card?.list.title}>
      <View className="sheet">
        {card && <PublicItems title={card.list.title} items={card.list.items} />}
        {family && card && (
          <SelectionSheet<number>
            title="领取到哪个家庭？"
            disabled={busy || family.familyIds.length === 1}
            triggerClassName="link choice"
            trigger={'领取到 ' + familyName(family, family.familyId, directory)}
            onSelect={changeFamily}
          >
            {(choose) =>
              family.familyIds.map((id, i) => (
                <View key={id} className="person-item" onClick={() => choose(i)}>
                  <Avatar value={directory?.find((d) => d.familyId === id)?.avatar} />
                  {familyName(family, id, directory)}
                  {id === family.familyId ? ' · 当前' : ''}
                </View>
              ))
            }
          </SelectionSheet>
        )}
        {plans}
        {info?.state === 'older' && <View className="hint">我家已采用更新版本</View>}
        {!card && failed && (
          <>
            <View className="section">清单暂时无法打开</View>
            <View className="link" onClick={retry}>
              点此重试
            </View>
          </>
        )}
        <View className="dock">
          {card && (
            <>
              {cardActors.length > 0 && (
                <Picker
                  mode="selector"
                  range={cardActors.map((a) => a.label)}
                  value={cardActors.findIndex((a) => a.id === actor)}
                  disabled={busy}
                  onChange={(e) => select(Number(e.detail.value))}
                >
                  <View className="link center choice">
                    {actorPrefix}
                    {cardActors.find((a) => a.id === actor)?.label}
                  </View>
                </Picker>
              )}
              {failed && <View className="problem">领取结果未确认，请重试</View>}
              <Button
                className="action"
                disabled={busy}
                onClick={info?.state === 'creating' && !info.canResume ? retry : card.claimed ? home : claim}
              >
                {busy
                  ? '正在加入'
                  : info?.state === 'creating'
                    ? info.canResume
                      ? '继续领取'
                      : '刷新进度'
                    : card.claimed
                      ? '查看我家清单'
                      : failed
                        ? '重试领取'
                        : '加入我家'}
              </Button>
            </>
          )}
          {!card && failed && (
            <Button className="action" onClick={home}>
              返回我家
            </Button>
          )}
        </View>
      </View>
    </Sheet>
  )
}
