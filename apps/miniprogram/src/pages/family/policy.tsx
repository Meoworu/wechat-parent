import { PersonPicker } from '../../components/PersonPicker'
import { useState } from 'react'
import { Picker, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { bands, days, kinds, modes } from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { bus, today } from '../../services'
import { bandNames, dayNames, kindNames, useMemory, describeRange } from '../../services/agent'

function Select({
  title,
  labels,
  index,
  change
}: {
  title: string
  labels: string[]
  index: number
  change: (i: number) => void
}) {
  return (
    <Picker mode="selector" value={index} range={labels} onChange={(e) => change(Number(e.detail.value))}>
      <View className="select-line">
        {title}
        <View className="choice">{labels[index]}</View>
      </View>
    </Picker>
  )
}
const format = (ms: number) => new Date(ms + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
export default function PolicyPage() {
  const { session, current, write, notice, error, refresh } = useMemory()
  const [child, pickChild] = useState(0),
    [kind, pickKind] = useState(0),
    [day, pickDay] = useState(0),
    [band, pickBand] = useState(0)
  const [mode, pickMode] = useState(0),
    [person, pickPerson] = useState(0)
  const [date, pickDate] = useState(today() ?? ''),
    [start, from] = useState('15:00'),
    [end, to] = useState('18:00')
  if (!current)
    return (
      <Sheet title="分工设置">
        <View className="sheet inline-error" onClick={refresh}>
          {error}
        </View>
      </Sheet>
    )
  const {
    memory,
    roster: { children, caregivers }
  } = current
  const bound = caregivers.some((c) => c.memberRef === session?.actorId)
  const scope = {
    childId: children[child]?.childId,
    taskKind: kinds[kind],
    dayKind: days[day],
    timeBand: bands[band]
  }
  const names = ['只建议', '自动填入指定人', '按三次确认自动填入']
  async function save() {
    const target = caregivers[person]
    if (!scope.childId || (mode !== 2 && !target)) return
    const ok = await Taro.showModal({
      title: '保存这条规则？',
      content:
        children[child].nickname +
        ' · ' +
        describeRange(scope) +
        '。' +
        names[mode] +
        (mode === 2 ? '' : ' · ' + target.label) +
        '。替换相同范围的设置，已有待办不变。' +
        (mode && !memory.autoEnabled ? '自动分工尚未开启。' : ''),
      confirmText: '保存'
    })
    if (ok.confirm)
      await write((x) =>
        bus.call('policy.set', {
          ...x,
          scope,
          mode: modes[mode],
          caregiverId: mode === 2 ? undefined : target.caregiverId
        })
      )
  }
  function absence() {
    const startAt = Date.parse(date + 'T' + start + ':00+08:00'),
      endAt = Date.parse(date + 'T' + end + ':00+08:00')
    if (!(startAt < endAt)) return Taro.showToast({ title: '请检查起止时间', icon: 'none' })
    return write((x) => bus.call('availability.set', { ...x, startAt, endAt }))
  }
  return (
    <Sheet title="分工设置">
      <View className="sheet">
        {memory.canManage && (
          <>
            <View className="section">自动分工</View>
            <View className="hint">仅对新待办按已授权的规则填人。接送仍需确认。</View>
            <View
              className="link toggle-auto"
              aria-role="button"
              onClick={async () => {
                if (
                  !memory.autoEnabled &&
                  !(
                    await Taro.showModal({
                      title: '开启自动分工？',
                      content: '启用本家所有有效的自动规则。只建议的规则保持不变。',
                      confirmText: '开启'
                    })
                  ).confirm
                )
                  return
                await write((x) => bus.call('settings.update', { ...x, autoEnabled: !memory.autoEnabled }))
              }}
            >
              {memory.autoEnabled ? '已开启 · 停用自动分工' : '已关闭 · 开启自动分工'}
            </View>
            <View className="section">添加规则</View>
            {!children.length || !caregivers.length ? (
              <View className="hint">请先在我的家庭登记孩子和家人。</View>
            ) : (
              <>
                <PersonPicker
                  title="哪个孩子"
                  rowClass="select-line"
                  people={children}
                  index={child}
                  select={pickChild}
                />
                <Select title="事项" labels={kinds.map((k) => kindNames[k])} index={kind} change={pickKind} />
                <Select title="日期" labels={days.map((k) => dayNames[k])} index={day} change={pickDay} />
                <Select
                  title="时段"
                  labels={bands.map(
                    (k, i) => bandNames[k] + ' ' + ['05–10', '10–14', '14–18', '18–22', '22–05'][i] + ' 时'
                  )}
                  index={band}
                  change={pickBand}
                />
                <Select title="怎么安排" labels={names} index={mode} change={pickMode} />
                {mode !== 2 && (
                  <PersonPicker
                    title="优先人选"
                    rowClass="select-line"
                    people={caregivers}
                    index={person}
                    select={pickPerson}
                  />
                )}
                <View className="link save-policy" aria-role="button" onClick={save}>
                  保存规则
                </View>
              </>
            )}
          </>
        )}
        <View className="section">我没空的时间</View>
        {!bound ? (
          <View className="hint">请先在我的家庭绑定本人称呼。</View>
        ) : (
          <>
            <View className="hint">仅自己能看时间。家人只会看到需要核对的提示。</View>
            {memory.unavailable.map((u) => (
              <View key={u.startAt + '-' + u.endAt} className="line-actions">
                {format(u.startAt)} 至 {format(u.endAt).slice(-5)}
                <View
                  className="link danger"
                  onClick={() => write((x) => bus.call('availability.set', { ...x, ...u, remove: true }))}
                >
                  删除
                </View>
              </View>
            ))}
            <Picker mode="date" value={date} onChange={(e) => pickDate(e.detail.value)}>
              <View className="select-line">
                日期<View className="choice">{date}</View>
              </View>
            </Picker>
            <Picker mode="time" value={start} onChange={(e) => from(e.detail.value)}>
              <View className="select-line">
                从<View className="choice">{start}</View>
              </View>
            </Picker>
            <Picker mode="time" value={end} onChange={(e) => to(e.detail.value)}>
              <View className="select-line">
                至<View className="choice">{end}</View>
              </View>
            </Picker>
            <View className="link" aria-role="button" onClick={absence}>
              添加时段
            </View>
          </>
        )}
        {(error || notice) && (
          <View className="dock">
            <View className={error ? 'problem' : 'hint'} onClick={refresh}>
              {error || notice}
            </View>
          </View>
        )}
      </View>
    </Sheet>
  )
}
