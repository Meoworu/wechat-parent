import { CommandError } from '@orange/contracts'
import { unavailable } from './guards'
import type { Request } from './request'

export type Instruction = {
  requestId: string
  checkedText: string
  detailsVersion: number
  purgeAt: number
  version: number
}
export function instruction(r: Request, value: string): Instruction {
  if (typeof value !== 'string' || value.length > 180) throw new CommandError('INVALID_INPUT')
  return {
    requestId: r.requestId,
    checkedText: value.trim(),
    detailsVersion: r.detailsVersion,
    purgeAt: r.accessUntil,
    version: 1
  }
}
export function readChecked(
  items: Instruction[],
  r: Request,
  now: number,
  actor: string,
  authorizedActor?: string
) {
  if (r.state === 'open' ? actor !== r.creatorMemberId : r.state !== 'taken' || actor !== authorizedActor)
    unavailable()
  return (
    items.find((i) => i.requestId === r.requestId && i.detailsVersion === r.detailsVersion && now < i.purgeAt)
      ?.checkedText ?? unavailable()
  )
}
