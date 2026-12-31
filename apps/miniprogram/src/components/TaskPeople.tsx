import { PersonPicker } from './PersonPicker'
import { Avatar, Face } from './Avatar'
import { responsibility } from './HandoffStatus'
import { View } from '@tarojs/components'
import type { Roster } from '@orange/contracts'

export type People = { childId?: string; caregiverId?: string | null; intent?: 'once' | 'firstChoice' }
export function TaskPeople({
  roster,
  value,
  change,
  locked,
  task,
  freeze
}: {
  roster: Roster
  value: People
  change(value: People): void
  locked: boolean
  task?: import('@orange/contracts').TaskView
  freeze?: boolean
}) {
  const { children, caregivers } = roster
  const child = children.findIndex((c) => c.childId === value.childId)
  const person = caregivers.findIndex((c) => c.caregiverId === value.caregiverId)
  const owner = caregivers[person]
  return (
    <>
      <PersonPicker
        title="哪个孩子"
        people={children}
        index={child}
        empty="不指定"
        disabled={freeze ?? locked}
        select={(i) => change({ ...value, childId: children[i]?.childId })}
      />
      {task?.help?.state === 'taken' || task?.help?.state === 'done' || task?.assignmentState === 'replan' ? (
        <View className="field">
          谁负责
          <View className="help-owner">
            {task.help?.state === 'taken' && (task.help.alias ? <Avatar /> : <Face person={owner} />)}
            {responsibility(task)}
          </View>
        </View>
      ) : (
        <PersonPicker
          title="谁负责"
          people={caregivers}
          index={person}
          empty="待安排"
          disabled={locked}
          select={(i) => change({ ...value, caregiverId: caregivers[i]?.caregiverId ?? null })}
        />
      )}
      {owner && !owner.memberRef && <View className="hint">仅分工，请记得告诉对方。</View>}
      {(!children.length || !caregivers.length) && (
        <View className="hint">可在首页的“我的家庭”里添加孩子和家人。</View>
      )}
    </>
  )
}
