import {
  chatDays,
  type Bus,
  type Proposal,
  type Session,
  type PublicationRow,
  type ActivityMine
} from '@orange/contracts'
import { sameScope } from './session'
import { activityLabel, responseLabel } from '../activity/share'
import type { ChatCard } from './card'
type Scope = Pick<Session, 'actorId' | 'familyId' | 'membershipGeneration'>
export type Topic = Extract<Proposal, { op: 'query' }>['topic']
export type Answer = {
  text: string
  url?: string
  label?: string
  ended?: boolean
  activityId?: string
  requestId?: string
}
const unavailable = { text: '暂时查不到最新情况。' }
export async function query(
  bus: Bus,
  scope: Scope,
  topic: Topic,
  text: string,
  b: ChatCard['bindings'] | undefined,
  current: () => boolean,
  today?: string
): Promise<Answer> {
  const { familyId } = scope
  function validate() {
    if (!current()) throw Error()
  }
  async function read(): Promise<Answer> {
    if (topic === 'attendance') {
      let id = b?.activityId
      if (!id && b?.taskId) {
        const status = await bus.call('activity.status', { familyId, taskId: b.taskId })
        if (!status.activityId) return { text: '还没发布邀请。' }
        id = status.activityId
      }
      if (b && !id) return { text: '请先选择已发布的活动。' }
      let ref: string | undefined
      if (id) ref = (await bus.call('activity.status', { activityId: id })).ref
      else {
        const all: ActivityMine[] = []
        let cursor: string | undefined
        do {
          validate()
          const page = await bus.call('activity.mine', { cursor })
          all.push(...page.rows)
          cursor = page.nextCursor
        } while (cursor)
        const named = all.filter((a) => text.includes(a.detail.title))
        const rows = named.length ? named : all
        if (rows.length !== 1)
          return {
            text: rows.length ? '想查看哪场活动？' : '还没有发起或回复过活动。',
            url: '/pages/activity/mine',
            label: '我的活动'
          }
        ref = rows[0].ref
      }
      validate()
      if (!ref) return unavailable
      const a = await bus.call('activity.open', { ref })
      const host = a.allowedActions.includes('summary')
      const summary = host ? await bus.call('activity.summary', { activityId: a.activityId }) : undefined
      if (summary && summary.status !== a.status) return unavailable
      const total = summary ? summary.total : a.total
      const status = activityLabel(a.status)
      return {
        text:
          a.detail.title +
          ' · ' +
          status +
          (total === null ? '' : '，已报名 ' + total + ' 人') +
          (summary?.counts.pending ? '，另有 ' + summary.counts.pending + ' 份待重新确认' : '') +
          (!host && a.myResponse ? '。' + responseLabel(a) : '') +
          '。',
        activityId: a.activityId,
        ended: a.status !== 'open',
        label: host ? '查看报名' : '查看邀请',
        url: host ? '/pages/activity/summary?id=' + a.activityId : '/pages/activity/index?ref=' + ref
      }
    }
    if (topic === 'claims') {
      const all: PublicationRow[] = []
      let cursor: string | undefined
      do {
        validate()
        const page = await bus.call('class.publications', { familyId, cursor })
        all.push(...page.rows)
        cursor = page.nextCursor
      } while (cursor)
      const named = all.filter((r) =>
        b
          ? r.sourceId === b.sourceId && (!b.revision || r.sourceRevision === b.revision)
          : text.includes(r.title)
      )
      const rows = named.length || b ? named : all
      if (rows.length !== 1)
        return {
          text: rows.length ? '请选择要查看的清单版本。' : '这一版还没有发布。',
          url: '/pages/publications/index',
          label: '查看发布记录'
        }
      const r = rows[0]
      if (r.feedbackMode !== 'first') return { text: '这一版没有开启领取反馈。' }
      const result = await bus.call('class.claims', { familyId, publicationId: r.publicationId })
      return {
        text: r.title + ' · 第 ' + r.sourceRevision + ' 版首次领取 ' + result.total + ' 家。',
        url: '/pages/publications/index?publicationId=' + r.publicationId,
        label: '查看领取'
      }
    }
    const list = await bus.call('schedule.list', { familyId })
    if (!('groups' in list)) return unavailable
    const days = today ? chatDays(text, today) : []
    const tasks = list.groups
      .flatMap((g) => g.tasks)
      .filter((t) => (!b?.taskId || t.taskId === b.taskId) && (!b?.copyId || t.copyId === b.copyId))
    const home = { url: '/pages/home/index', label: '查看日程' }
    if (topic === 'help') {
      const rows = b?.taskId ? tasks : tasks.filter((t) => t.help || t.handoffId)
      const named = rows.filter((t) => text.includes(t.title))
      const t = named.length === 1 ? named[0] : rows.length === 1 ? rows[0] : undefined
      if (!t)
        return { text: rows.length ? '请在日程里选择一件帮忙。' : '当前日程没有进行中的帮忙。', ...home }
      const state = await bus.call('help.status', { familyId, taskId: t.taskId })
      const note =
        state.progress?.state === 'waiting'
          ? '有人响应，等家人核对'
          : {
              open: '等待响应',
              offered: '有人响应',
              taken: '已接手',
              ended: '帮忙已结束',
              changed: '请重新核对',
              done: '已完成',
              idle: '未发起帮忙'
            }[state.state]
      return {
        text: t.title + ' · ' + note + '。',
        ended: ['ended', 'done'].includes(state.state),
        requestId: t.handoffId,
        url: '/pages/task/index?id=' + t.taskId,
        label: state.progress?.canReview ? '查看响应' : '查看日程'
      }
    }
    const rows = tasks.filter(
      (t) =>
        !['cancelled', 'left'].includes(t.activity?.state ?? '') &&
        (!days.length || days.includes(t.homeSchedule?.date ?? t.sourceFacts?.date ?? '')) &&
        (!text.includes('集合') || t.sourceFacts?.kind === 'meeting')
    )
    const named = rows.filter((t) => text.includes(t.title) || (!!t.childName && text.includes(t.childName)))
    const chosen = named.length ? named : rows
    return {
      text: chosen.length
        ? chosen
            .slice(0, 5)
            .map((t) => {
              const s = text.includes('集合') ? t.sourceFacts : (t.homeSchedule ?? t.sourceFacts)
              return [
                t.childName,
                t.title,
                s?.date,
                s && 'time' in s ? s.time : s && 'period' in s ? s.period : '',
                t.caregiverLabel,
                t.done ? '已完成' : '',
                t.activity?.state === 'outdated' ? '待更新' : ''
              ]
                .filter(Boolean)
                .join(' ')
            })
            .join('；') + (chosen.length > 5 ? ' 等 ' + chosen.length + ' 件。' : '。')
        : '没有查到对应的安排。',
      ...home
    }
  }
  try {
    validate()
    if (!sameScope(scope, await bus.call('session.open', {}))) return unavailable
    validate()
    const value = await read()
    validate()
    return value
  } catch {
    return unavailable
  }
}
