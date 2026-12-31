import {
  CommandError,
  activityGroups,
  preparationIndex,
  suggestionCheck,
  retained,
  requireVersion,
  type Handlers,
  type Notice,
  type PreparationDraft,
  type Suggestion
} from '@orange/contracts'
import { mockTravel } from './travel'
import type { Runtime } from './runtime'
import type { Store } from './store'

// 模拟包只回放固定动作，真实场景组合与权限判断留在云函数。
function replay(notice: Notice, childId: string | undefined, revision: number): PreparationDraft {
  const title = notice.title
  const date = notice.items.find((i) => i.kind !== 'deadline')?.date
  const data: PreparationDraft = { revision, version: 1, childId, decisions: [], scene: 'other' }
  const facts = notice.items.map((i) => i.title).join('，')
  const supplied: Partial<Record<Suggestion['action'], RegExp>> = {
    towel: /浴巾|毛巾/,
    swimsuit: /泳衣/,
    goggles: /泳镜/,
    change: /换洗/,
    water: /供水|饮用水|装好水|不用带水|禁止带水/,
    bag: /检查书包/,
    gear: /肩带|拉链/,
    shoes: /运动鞋/,
    dry: /晾晒/,
    stationery: /文具/
  }
  const add = (action: Suggestion['action'], phase: Suggestion['phase'], text: string, reason: string) => {
    if (supplied[action]?.test(facts)) return
    data.decisions.push({
      action,
      phase,
      actionKey: [childId ?? 'all', action, phase].join('_'),
      title: text,
      reason,
      state: 'kept',
      date:
        phase === 'before' && date
          ? new Date(Date.parse(date + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
          : date
    })
  }
  if (notice.items.every((i) => i.kind === 'deadline' || /回执|线上提交/.test(i.title))) return data
  if (/春游|湿地|秋游/.test(title)) {
    data.scene = 'outing'
    add('bag', 'before', '检查书包', '提前按清单装好')
    add('gear', 'before', '检查背包肩带和拉链', '出门要背一段路')
    if (!notice.items.some((i) => /饮用水|装好水/.test(i.title)))
      add('water', 'departure', '装好饮用水', '途中方便补水')
    add('break', 'during', '休息时提醒孩子喝水', '活动中及时补水')
    add('return', 'after', '清空背包，检查随身物品', '整理带回的东西')
  } else if (/游泳/.test(title)) {
    data.scene = 'swimming'
    add('swimsuit', 'before', '装好泳衣', '下水前换装')
    add('goggles', 'before', '准备泳镜', '下水时使用')
    add('towel', 'before', '准备浴巾', '上岸后擦干')
    add('change', 'before', '装好换洗衣物', '湿衣服要换下')
    add('dry', 'after', '晾晒泳衣', '避免闷在包里')
  } else if (/家长会/.test(title)) {
    data.scene = 'meeting'
    add('care', 'before', '提前安排孩子照护', '参会时照看孩子')
    add('questions', 'before', '记下想问老师的问题', '方便沟通')
  } else if (/考试/.test(title)) {
    data.scene = 'exam'
    add('study', 'before', '安排复习', '梳理重点')
    add('stationery', 'before', '检查文具', '提前试写')
    add('sleep', 'before', '安排好睡觉时间', '保证休息')
  } else if (/运动会/.test(title)) {
    data.scene = 'sports'
    add('shoes', 'before', '检查运动鞋', '确认鞋底完好')
    add('change', 'before', '准备换洗衣物', '方便更换')
  }
  return data
}
export function mockPreparation(store: Store, rt: Runtime): Partial<Handlers> {
  return {
    ...mockTravel(store, rt),
    'preparation.preview': (x) =>
      rt.run(() => {
        const db = store.data,
          { familyId } = x
        rt.session(familyId)
        if (!rt.agentAvailable) throw new CommandError('MANUAL_AVAILABLE')
        const kids = db.rosters[familyId].children
        const child = x.childId ?? (kids.length === 1 ? kids[0].childId : undefined)
        if (child && !kids.some((c) => c.childId === child)) throw new CommandError('FORBIDDEN')
        let notice: Notice
        if ('notice' in x) notice = x.notice
        else if ('copyId' in x) {
          const copy = db.copies.find(
            (c) => c.copyId === x.copyId && c.familyId === familyId && c.state === 'ready'
          )
          const card = copy && db.cards.find((c) => c.snapshotId === copy.snapshotId)
          if (!card) throw new CommandError('FORBIDDEN')
          notice = { title: card.title, items: card.publicItems }
        } else {
          const s = db.sources.find(
            (c) => c.sourceId === x.sourceId && c.homeFamilyId === familyId && c.authorId === rt.actor
          )
          if (!s) throw new CommandError('FORBIDDEN')
          if (s.preparation) return s.preparation
          notice = { title: s.title, items: s.reviewedItems }
        }
        const p = replay(notice, child, db.revisions[familyId] ?? 5)
        if ('copyId' in x) p.version = db.copies.find((c) => c.copyId === x.copyId)?.version ?? 1
        if ('copyId' in x && db.applied?.includes(x.copyId)) p.decisions = []
        for (const d of p.decisions) {
          const pref = db.agents?.[familyId]?.preferences?.find(
            (r) => r.childId === child && r.scene === p.scene && r.action === d.action
          )
          if (pref) d.title = pref.title
        }
        return p
      }),
    'preparation.apply': (x) =>
      store.write(rt, 'preparation.apply', x, (db) => {
        const { copyId, familyId, preparation: p } = x
        const copy = db.copies.find(
          (c) => c.copyId === copyId && c.familyId === familyId && c.snapshotId && c.state === 'ready'
        )
        if (!copy || copy.cancelled) throw new CommandError('FORBIDDEN')
        requireVersion(copy.version, x.expectedVersion)
        requireVersion(db.revisions[familyId] ?? 5, p.revision)
        if (db.applied?.includes(copyId)) throw new CommandError('STALE_VERSION')
        const card = db.cards.find((c) => c.snapshotId === copy.snapshotId)
        if (!card) throw new CommandError('FORBIDDEN')
        const index = preparationIndex(card.publicItems, activityGroups(card.title, card.publicItems))
        const main = db.tasks.find(
          (t) => t.familyId === familyId && t.copyId === copyId && t.localItemId === 'row-' + index
        )
        if (!main) throw new CommandError('FORBIDDEN')
        copy.version++
        copy.preparation = p
        if (p.trip) (db.trips ??= {})[main.taskId] = p.trip
        const additions = p.decisions.filter(retained).map(suggestionCheck)
        main.checklist = [...(main.checklist ?? []), ...additions]
        ;(db.applied ??= []).push(copyId)
        return { copyId, state: 'ready' as const, alreadyClaimed: false }
      })
  }
}
