import type { PublicFields, ActivityStatus } from '@orange/contracts'
export function invitationCard(d: PublicFields, ref: string, status: ActivityStatus) {
  if (status !== 'open' || !/^[a-f0-9]{48}$/.test(ref))
    return { title: '可爱小日程', path: '/pages/home/index' }
  return {
    title: '活动邀请 · ' + d.title + ' ' + d.date + ' ' + d.time + ' 集合',
    path: '/pages/activity/index?ref=' + ref
  }
}
export function partyCount(adults: string[], children: string[], plus: number, kids: number) {
  return { adults: new Set(['me', ...adults]).size + plus, children: new Set(children).size + kids }
}
export function responseLabel(a: Pick<import('@orange/contracts').ActivityOpen, 'myResponse' | 'status'>) {
  const r = a.myResponse
  return !r
    ? '未回复'
    : r.choice === 'no'
      ? '不参加'
      : (r.pending ? '待重新确认 · 原报 ' : a.status === 'cancelled' ? '原报 ' : '已报名 · ') +
        r.adults +
        ' 大 ' +
        r.children +
        ' 小'
}
export const activityLabel = (s: ActivityStatus) =>
  ({ open: '报名中', closed: '报名已结束', cancelled: '活动已取消' })[s]
