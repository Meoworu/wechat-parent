import { CommandError } from '@orange/contracts'
import { digest } from '../handoff/links'
export function page<T>(all: T[], scope: string, cursor?: string) {
  const start = cursor ? Number(cursor.split('_')[0]) : 0
  const sign = (i: number) => i + '_' + digest([scope, i, all.length])
  if (cursor && (!Number.isSafeInteger(start) || start < 1 || start >= all.length || cursor !== sign(start)))
    throw new CommandError('STALE_VERSION')
  const end = start + 20
  return { rows: all.slice(start, end), nextCursor: all.length > end ? sign(end) : undefined }
}
