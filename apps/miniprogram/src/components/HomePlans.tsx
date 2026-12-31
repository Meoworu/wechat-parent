import { disclosureClass, DisclosurePanel } from './Disclosure'
import { PersonPicker } from './PersonPicker'
import { personLabel, planNames } from '../services/roster'
import { Face } from './Avatar'
import { useEffect, useState } from 'react'
import { Picker, View } from '@tarojs/components'
import { activityGroups, pending, type ClaimPlan, type Fact, type Roster } from '@orange/contracts'
import { bus } from '../services'

// 只用于首次加入，不修改 Review、公共事项或分享快照。
export function HomePlans({
  title,
  familyId,
  items,
  plans,
  change,
  disabled
}: {
  title: string
  familyId: string
  items: Fact[]
  plans: ClaimPlan[]
  change: (next: ClaimPlan[], names?: Record<string, string>) => void
  disabled: boolean
}) {
  const [open, toggle] = useState(false)
  const [roster, set] = useState<Roster>()
  useEffect(() => {
    if (!open) return
    let active = true
    if (roster?.children.some((c) => c.familyId !== familyId)) set(undefined)
    bus.call('family.roster', { familyId }).then(
      (r) => {
        if (active) set(r)
      },
      () => {}
    )
    return () => {
      active = false
    }
  }, [familyId, open])
  const groups = activityGroups(title, items)
  if (!groups.some(({ index }) => items[index].date && !pending(items[index]))) return null
  const children = roster?.children.filter((c) => c.familyId === familyId) ?? []
  const names = planNames(children, plans)
  return (
    <>
      <View
        className={'link home-plans ' + disclosureClass(open)}
        aria-role="button"
        onClick={() => toggle(!open)}
      >
        {open
          ? '收起我家安排'
          : plans.length
            ? '我家安排 · ' + plans.length + ' 件' + (names ? ' · ' + names : '')
            : '我家安排（选填）'}
      </View>
      <DisclosurePanel open={open}>
        <View className="hint">只在首次加入我家时使用，不随清单分享。</View>
        {groups.map(({ index, title: label }) => {
          const row = items[index]
          const date = row.date
          if (!date || pending(row)) return null
          const current = plans.find((p) => p.index === index)
          const other = plans.filter((p) => p.index !== index)
          const time = current?.homeSchedule
          const child = children.findIndex((c) => c.childId === current?.childId)
          return (
            <View key={index}>
              <View>{label}</View>
              <View className="line-actions">
                {children.length > 1 && (
                  <PersonPicker
                    title="哪个孩子"
                    people={children}
                    index={child}
                    empty="不指定"
                    disabled={!open || disabled}
                    select={(i) =>
                      change(
                        [...other, { index, ...current, childId: children[i]?.childId }],
                        Object.fromEntries(children.map((c) => [c.childId, c.nickname]))
                      )
                    }
                  >
                    <View className="link choice">
                      <Face person={children[child]} />
                      {personLabel(children, child) || '选孩子'}
                    </View>
                  </PersonPicker>
                )}
                <Picker
                  mode="time"
                  disabled={!open || disabled}
                  value={time?.precision === 'minute' ? time.time : undefined}
                  onChange={(e) =>
                    change([
                      ...other,
                      {
                        index,
                        ...current,
                        homeSchedule: { date, precision: 'minute', time: e.detail.value }
                      }
                    ])
                  }
                >
                  <View className="link choice">
                    {date.slice(5)} · {time?.precision === 'minute' ? time.time : '选时间'}
                  </View>
                </Picker>
                {current && !disabled && (
                  <View className="link danger" onClick={() => change(other)}>
                    清除
                  </View>
                )}
              </View>
            </View>
          )
        })}
      </DisclosurePanel>
    </>
  )
}
