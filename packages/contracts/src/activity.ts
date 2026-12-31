import { classify } from './classify'
import { transport } from './agent'
import { CommandError, type ID } from './common'
import type { Fact } from './notice'
import type { Task, CheckItem } from './task'
import { privateId, type Suggestion } from './preparation'

export type ActivityItem = Fact & { itemId?: ID; scope?: 'public' | 'home' }
export type ActivityGroup = { index: number; title: string; checks: number[] }

// 一次调用只处理同一份活动。保留原始下标，排序不会改变编辑或领取的目标。
export function activityGroups(title: string, items: ActivityItem[]): ActivityGroup[] {
  const name = title.replace(/(?:通知|清单)$/, '').trim()
  const groups = items.map((row, index) => ({
    index,
    title:
      row.kind === 'meeting' && /^(?:到.+)?集合$/.test(row.title) && name && name !== '班级'
        ? name
        : row.title,
    checks: [] as number[]
  }))
  const parents = groups.filter(({ index }) => items[index].kind === 'meeting')
  const roots = groups.filter(({ index }) => {
    const row = items[index]
    if (row.kind !== 'item' || /^(?:提交|上交|购买|买|缴费|报名|预约|归还|签回执|参加|开会|复诊|去医院)/.test(row.title) || !row.date || row.candidates?.length || transport(classify(row.title)))
      return true
    const matches = parents.filter((p) => {
      const main = items[p.index]
      return (
        main.date === row.date &&
        (!row.time || main.time === row.time) &&
        (!row.place || row.place === main.place) &&
        main.scope === row.scope
      )
    })
    if (matches.length !== 1) return true
    matches[0].checks.push(index)
    return false
  })
  // 已识别活动、只有穿戴和携带要求时，日期本身就是活动节点，不能虚构集合时间。
  const nested = new Set<number>()
  if (name && !/^(班级|家庭|待办|事项|我的|我家)$/.test(name)) {
    const byDay = new Map<string, ActivityGroup[]>()
    for (const group of roots) {
      const row = items[group.index]
      if (
        !row.date ||
        row.kind !== 'item' ||
        row.time ||
        row.place ||
        row.candidates ||
        row.scope === 'home' ||
        !/^(请)?(带|自带|携带|穿|戴|准备)/.test(row.title) ||
        transport(classify(row.title)) ||
        parents.some((p) => items[p.index].date === row.date && items[p.index].scope === row.scope)
      )
        continue
      const bucket = byDay.get(row.date) ?? []
      bucket.push(group)
      byDay.set(row.date, bucket)
    }
    for (const bucket of byDay.values()) {
      if (bucket.length < 2) continue
      const [main, ...other] = bucket
      main.title = name
      main.checks = bucket.map((g) => g.index)
      for (const g of other) nested.add(g.index)
    }
  }
  return roots
    .filter((g) => !nested.has(g.index))
    .sort((a, b) => {
      const key = (r: Fact) => (r.date ?? '9999-12-31') + ' ' + (r.time ?? '99:99')
      const x = key(items[a.index]),
        y = key(items[b.index])
      return x < y ? -1 : x > y ? 1 : a.index - b.index
    })
}

export function preparationIndex(items: ActivityItem[], groups: ActivityGroup[]) {
  const publicGroups = groups.filter((g) => items[g.index].scope !== 'home')
  const candidates = publicGroups.length ? publicGroups : groups
  return (
    candidates.find((g) => items[g.index].kind === 'meeting') ??
    candidates.find((g) => items[g.index].kind !== 'deadline') ??
    candidates[0]
  )?.index
}

export function requirementChecks(items: ActivityItem[], group: ActivityGroup): CheckItem[] {
  return group.checks.map((i) => {
    const r = items[i]
    return {
      itemId: r.itemId ?? 'row-' + i,
      title: r.title,
      privateNote: r.scope === 'home',
      done: false,
      doneVersion: 0
    }
  })
}
export function suggestionCheck(d: Suggestion): CheckItem {
  return {
    itemId: privateId(d),
    title: d.title,
    phase: d.phase,
    date: d.date,
    time: d.time,
    privateNote: true,
    done: false,
    doneVersion: 0
  }
}
export function checkItem(task: Task, itemId: string, expectedVersion: number, done: boolean) {
  const item = task.checklist?.find((c) => c.itemId === itemId)
  if (!item) throw new CommandError('FORBIDDEN')
  if (item.done === done) return task
  if (item.doneVersion !== expectedVersion) throw new CommandError('STALE_VERSION')
  return {
    ...task,
    checklist: task.checklist!.map((c) => (c === item ? { ...c, done, doneVersion: c.doneVersion + 1 } : c))
  }
}
