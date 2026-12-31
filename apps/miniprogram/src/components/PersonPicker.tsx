import type { ReactNode } from 'react'
import { View } from '@tarojs/components'
import type { Caregiver, Child } from '@orange/contracts'
import { Face } from './Avatar'
import { SelectionSheet } from './SelectionSheet'

type Person = Child | Caregiver
import { personLabel } from '../services/roster'

export function PersonPicker({
  title,
  people,
  index,
  select,
  empty,
  disabled,
  children,
  rowClass = 'field'
}: {
  title: string
  people: Person[]
  index: number
  select: (index: number) => void
  empty?: string
  disabled?: boolean
  children?: ReactNode
  rowClass?: string
}) {
  const current = people[index]
  function option(i: number, choose: (index: number) => void) {
    const p = people[i]
    const name = p ? personLabel(people, i) : empty
    const note = p && 'caregiverId' in p ? (p.memberRef ? '已加入' : '仅分工') : ''
    const key = !p ? 'empty' : 'childId' in p ? p.childId : p.caregiverId
    return (
      <View
        key={key}
        className={'person-item' + (i === index ? ' active' : '')}
        aria-role="button"
        aria-label={name + (note ? '，' + note : '') + (i === index ? '，已选' : '')}
        onClick={() => choose(i)}
      >
        <Face person={p} size="normal" />
        <View className="person-name">{name}</View>
        {note && <View className="person-note">{note}</View>}
        <View className="person-mark" />
      </View>
    )
  }
  return (
    <SelectionSheet
      title={title}
      disabled={disabled}
      triggerClassName="person-select"
      onSelect={select}
      trigger={
        children ?? (
          <View className={rowClass}>
            {title}
            <View className="choice">
              <Face person={current} />
              {current ? personLabel(people, index) : empty}
            </View>
          </View>
        )
      }
    >
      {(choose) => (
        <>
          {empty && option(-1, choose)}
          {people.map((_, i) => option(i, choose))}
        </>
      )}
    </SelectionSheet>
  )
}
