import { ActionIcon } from './ActionIcon'
import { Button, Picker, Text, Textarea, View } from '@tarojs/components'
import { activityGroups, pending, type Fact, type ReviewItem } from '@orange/contracts'
import { useState } from 'react'
import { today } from '../services'
import './PublicItems.scss'

export function dayText(date?: string) {
  if (!date) return ''
  return date.slice(5).replace('-', '/') + ' 周' + '日一二三四五六'[new Date(date + 'T00:00:00Z').getUTCDay()]
}

export function PublicItems({
  title,
  items,
  edit,
  removeCheck,
  dateHints
}: {
  title: string
  items: Fact[]
  edit?: (index: number) => void
  removeCheck?: (index: number) => void
  dateHints?: ReadonlyMap<string, string>
}) {
  if (!items.length) return <View className="hint">还没有事项，请先加一件</View>
  return (
    <View>
      {activityGroups(title, items).map(({ index: i, title: label, checks }, ordinal) => {
        const row = items[i]
        const missing = pending(row)
        const hint =
          !row.date && 'itemId' in row && typeof row.itemId === 'string' && dateHints?.get(row.itemId)
        const home = 'scope' in row && row.scope === 'home'
        return (
          <View key={i} className="public-group">
            <View
              className="public-row"
              aria-label={edit && !checks.includes(i) ? '编辑' + label : undefined}
              aria-role={edit && !checks.includes(i) ? 'button' : undefined}
              onClick={() => !checks.includes(i) && edit?.(i)}
            >
              <View className="ordinal">{ordinal + 1}</View>
              <View className="public-body">
                <View className="public-title">{label}</View>
                <View className="facts">
                  {row.date && <Text>{dayText(row.date)}</Text>}
                  {row.time && (
                    <Text>
                      {row.time}
                      {row.kind === 'deadline' ? ' 前' : ''}
                    </Text>
                  )}
                  {(row.place || (row.kind === 'meeting' && row.title !== label)) && (
                    <View>
                      {row.place}
                      {row.kind === 'meeting' && row.title !== label ? row.title : ''}
                    </View>
                  )}
                </View>
                {missing && (
                  <View className="problem">
                    {hint && '原文“' + hint + '” · '}
                    {missing}待确认 {row.candidates?.join(' 或 ')}
                  </View>
                )}
                {home && <View className="private-note">仅我家可见</View>}
              </View>
              {edit && !checks.includes(i) && (
                <View className="edit-row" aria-hidden>
                  <ActionIcon name="edit" />
                </View>
              )}
            </View>
            {checks.map((index) => (
              <View key={index} className="public-check">
                <View className="check-dot" />
                <View className="check-label">{items[index].title}</View>
                {removeCheck && (
                  <View
                    className="remove-check"
                    aria-role="button"
                    aria-label={'删除' + items[index].title}
                    onClick={() => removeCheck(index)}
                  >
                    <ActionIcon name="trash" />
                  </View>
                )}
              </View>
            ))}
          </View>
        )
      })}
    </View>
  )
}

const kinds = ['item', 'meeting', 'deadline'] as const
const labels = ['一般事项', '集合', '截止要求']
export function ItemEditor({
  privateOnly,
  item,
  cancel,
  remove,
  save,
  dateHint
}: {
  privateOnly?: boolean
  dateHint?: string
  item: ReviewItem
  cancel(): void
  remove?: () => void
  save(value: ReviewItem): void
}) {
  const [row, set] = useState(item)
  const [error, setError] = useState('')
  const change = (patch: Partial<ReviewItem>) => {
    set({ ...row, ...patch })
    setError('')
  }
  const chooseTime = (time?: string) => change({ time, candidates: undefined })
  return (
    <View className="sheet">
      <View className="section">{remove ? '修改事项' : '添加事项'}</View>
      <View className="writing compact">
        <Textarea
          maxlength={-1}
          value={row.title}
          placeholder="要做什么？"
          aria-label="事项"
          onInput={(e) => change({ title: e.detail.value })}
        />
      </View>
      <Picker
        mode="selector"
        range={labels}
        value={kinds.indexOf(row.kind)}
        onChange={(e) => change({ kind: kinds[Number(e.detail.value)] })}
      >
        <View className="select-line">
          类型<View className="choice">{labels[kinds.indexOf(row.kind)]}</View>
        </View>
      </Picker>
      {dateHint && !row.date && <View className="problem">原文“{dateHint}”，请确认日期</View>}
      <Picker
        mode="date"
        value={row.date ?? today() ?? ''}
        onChange={(e) => change({ date: e.detail.value })}
      >
        <View className="select-line">
          日期<View className="choice">{row.date || '待确认'}</View>
        </View>
      </Picker>
      <View className="line-actions">
        <Picker
          className="public-body"
          mode="time"
          value={row.time}
          onChange={(e) => chooseTime(e.detail.value)}
        >
          <View className="select-line">
            {row.kind === 'deadline' ? '截止时间' : '时间'}
            <View className="choice">{row.time || (row.kind === 'item' ? '选填' : '待确认')}</View>
          </View>
        </Picker>
        {row.time && (
          <View className="link danger" onClick={() => chooseTime()}>
            清除
          </View>
        )}
      </View>
      {row.candidates && (
        <View className="line-actions">
          请选择
          {row.candidates.map((time) => (
            <View key={time} className="link" onClick={() => chooseTime(time)}>
              {time}
            </View>
          ))}
        </View>
      )}
      <View className="select-line">
        地点
        <Textarea
          className="place-input"
          autoHeight
          maxlength={-1}
          aria-label="地点"
          value={row.place ?? ''}
          placeholder={row.kind === 'meeting' ? '待确认' : '选填'}
          onInput={(e) => change({ place: e.detail.value })}
        />
      </View>
      {!privateOnly && (
        <View
          className="select-line"
          aria-role="button"
          onClick={() => change({ scope: row.scope === 'home' ? 'public' : 'home' })}
        >
          仅我家可见<View>{row.scope === 'home' ? '✓ 已排除分享' : '未开启'}</View>
        </View>
      )}
      {remove && (
        <View className="link danger" onClick={remove}>
          删除事项
        </View>
      )}
      <View className="dock">
        {error && <View className="problem">{error}</View>}
        <View className="action-pair">
          <Button className="action secondary" onClick={cancel}>
            取消
          </Button>
          <Button
            className="action"
            onClick={() => {
              if (row.title.trim().length > 120 || (row.place?.trim().length ?? 0) > 120) {
                setError('事项和地点各限 120 字')
                return
              }
              if (!row.title.trim()) {
                setError('请填写事项')
                return
              }
              save({ ...row, title: row.title.trim(), place: row.place?.trim() || undefined })
            }}
          >
            完成
          </Button>
        </View>
      </View>
    </View>
  )
}
