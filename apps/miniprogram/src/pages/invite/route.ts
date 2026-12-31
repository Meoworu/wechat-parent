export function inviteReference(params: Record<string, string | undefined>) {
  return Object.keys(params).every((k) => k === 'ref' || k.startsWith('$taro')) &&
    params.ref &&
    /^[a-f0-9]{48}$/.test(params.ref)
    ? params.ref
    : undefined
}
export function invitePath(ref: string) {
  if (!inviteReference({ ref })) throw Error('无效邀请')
  return '/pages/invite/index?ref=' + ref
}

import type { Session } from '@orange/contracts'
import { scopeKey } from '../../services/session'
export const invitationTitle = '邀请你一起照顾孩子'
export const privateHint = '请单独发给本人，对方确认后就能查看所有孩子的日程。'
export function shareEntry(session: Session) {
  const key = scopeKey(session)
  let url: string | undefined
  return {
    ready(ref: string) {
      url = invitePath(ref)
    },
    clear() {
      url = undefined
    },
    path(current: Session | undefined, from: string) {
      if (current && scopeKey(current) === key && from === 'button' && current.role === 'owner') return url
    }
  }
}
export function deadline(ms: number) {
  const d = new Date(ms + 28800000)
  return d.getUTCMonth() + 1 + '月' + d.getUTCDate() + '日 ' + d.toISOString().slice(11, 16)
}
