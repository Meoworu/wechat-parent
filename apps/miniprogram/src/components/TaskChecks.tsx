import { memo, useCallback, useRef, useState } from 'react'
import { Checkbox, CheckboxGroup, Label, View } from '@tarojs/components'
import { CommandError, phaseNames, type CheckItem, type Input, type TaskView } from '@orange/contracts'
import { bus } from '../services'
import { newId, save } from '../services/write'
import { disclosureClass } from './Disclosure'
import './TaskChecks.scss'

type Request = Input<'task.check'>
type RowState = {
  saved?: CheckItem
  saving?: Request
  pending?: Request
  message?: string
}

const CheckRow = memo(function CheckRow({
  itemId, title, done, doneVersion, phase, date, time, state, toggle
}: CheckItem & {
  state?: RowState
  toggle: (itemId: string, done: boolean, version: number, prior?: Request) => void
}) {
  const saving = !!state?.saving
  const retry = () => toggle(itemId, !done, doneVersion, state?.pending)
  return (
    <View>
      <CheckboxGroup onChange={retry}>
        <Label className={'activity-check' + (saving ? ' syncing' : '')}>
          <Checkbox
            className="check-control"
            checked={done}
            value={itemId}
            aria-label={title}
            disabled={!!state?.pending}
            color="#586d36"
          />
          <View className="check-copy">
            <View className={done ? 'check-done' : ''}>{title}</View>
            {phase && (
              <View className="check-when">
                {[date?.slice(5).replace('-', '/'), phaseNames[phase], time].filter(Boolean).join(' · ')}
              </View>
            )}
          </View>
          <View className="check-when check-sync" aria-hidden={!saving}>同步中</View>
        </Label>
      </CheckboxGroup>
      {state?.message && <View className="problem" onClick={retry}>{state.message}</View>}
    </View>
  )
})

// 每个子项独立同步。按 itemId 合并回包，避免并行勾选时旧清单覆盖其他行。
export function TaskChecks({ task, compact = false }: { task: TaskView; compact?: boolean }) {
  const [expanded, show] = useState(!compact)
  const [states, setStates] = useState(() => new Map<string, RowState>())
  const locks = useRef(new Set<string>())
  const { familyId, taskId } = task
  const toggle = useCallback(async (itemId: string, done: boolean, version: number, prior?: Request) => {
    if (locks.current.has(itemId)) return
    locks.current.add(itemId)
    const request = prior ?? { familyId, taskId, itemId, operationId: newId(), expectedVersion: version, done }
    function update(next: RowState) {
      setStates(prev => new Map(prev).set(itemId, { saved: prev.get(itemId)?.saved, ...next }))
    }
    update({ saving: request })
    try {
      const result = await save(bus, 'task.check', request, !!prior)
      const saved = result.task.checklist?.find(c => c.itemId === itemId)
      update({ saved })
    } catch (error) {
      if (error instanceof CommandError && error.code === 'CHECK_STATUS') {
        update({ pending: request, message: '勾选结果待核对，点此重试' })
      } else {
        update({
          message: error instanceof CommandError && error.code === 'STALE_VERSION'
            ? '清单有更新，请重新打开核对'
            : '未能同步，请重新勾选'
        })
      }
    } finally {
      locks.current.delete(itemId)
    }
  }, [familyId, taskId])
  const rows = (task.checklist ?? []).map(c => {
    const state = states.get(c.itemId)
    const latest = state?.saved && state.saved.doneVersion > c.doneVersion ? state.saved : c
    return state?.saving ? { ...latest, done: state.saving.done } : latest
  })
  if (!rows.length) return null
  return (
    <View className={'activity-checks' + (compact ? ' compact' : '')}>
      <View
        className={'link check-progress ' + disclosureClass(expanded)}
        aria-role="button"
        onClick={() => show(!expanded)}
      >
        准备清单 · 已核对 {rows.filter(c => c.done).length}/{rows.length}
      </View>
      {expanded && ['老师要求', '我家安排', '小橘子建议 · 仅我家'].map((label, index) => {
        const part = rows.filter(c => (c.phase ? 2 : c.privateNote ? 1 : 0) === index)
        if (!part.length) return null
        return (
          <View key={label}>
            <View className="check-section">{label}</View>
            {part.map(c => (
              <CheckRow key={c.itemId} {...c} state={states.get(c.itemId)} toggle={toggle} />
            ))}
          </View>
        )
      })}
    </View>
  )
}
