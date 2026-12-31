import Taro from '@tarojs/taro'
import type { CalendarAdapter } from './calendar'
import { safeCard } from './share'
import { inviteReference, invitationTitle } from '../pages/invite/route'
export function inviteCard(path?: string) {
  const prefix = '/pages/invite/index?ref='
  return path?.startsWith(prefix) && inviteReference({ ref: path.slice(prefix.length) })
    ? { ...safeCard, title: invitationTitle, path }
    : safeCard
}
export const writeCalendar: CalendarAdapter = async (event) => {
  const repeated = !!event.repeatInterval
  if (!Taro.canIUse(repeated ? 'addPhoneRepeatCalendar' : 'addPhoneCalendar')) return 'unsupported'
  try {
    if (repeated)
      await Taro.addPhoneRepeatCalendar({
        ...event,
        repeatInterval: event.repeatInterval as 'day' | 'week' | 'month'
      })
    else await Taro.addPhoneCalendar(event)
    return 'success'
  } catch (e) {
    const message = String((e as { errMsg?: string }).errMsg)
    return /cancel/i.test(message) ? 'cancel' : /deny|denied|auth/i.test(message) ? 'denied' : 'failed'
  }
}
export async function authorizeOnce(templateId?: string) {
  if (!templateId) return 'unknown' as const
  try {
    const reply = await Taro.requestSubscribeMessage({
      tmplIds: [templateId]
    } as Taro.requestSubscribeMessage.Option)
    return 'errCode' in reply
      ? ('unknown' as const)
      : reply[templateId] === 'accept'
        ? ('accepted' as const)
        : ('denied' as const)
  } catch {
    return 'unknown' as const
  }
}
