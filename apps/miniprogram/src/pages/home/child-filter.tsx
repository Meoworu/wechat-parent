import { PersonPicker } from '../../components/PersonPicker'
import { Face } from '../../components/Avatar'
import { View } from '@tarojs/components'
import type { Child } from '@orange/contracts'

export function ChildFilter({
  childrenList,
  current,
  select
}: {
  childrenList: Child[]
  current?: string
  select(id?: string): void
}) {
  if (childrenList.length < 2) return null
  const index = childrenList.findIndex((c) => c.childId === current)
  return (
    <PersonPicker
      title="查看孩子"
      people={childrenList}
      index={index}
      empty="全部孩子"
      select={(i) => select(childrenList[i]?.childId)}
    >
      <View className="child-filter">
        <Face person={childrenList[index]} />
        {childrenList[index]?.nickname ?? '全部孩子'}
        <View className="filter-arrow" />
      </View>
    </PersonPicker>
  )
}
