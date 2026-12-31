import { helpPath } from '../pages/help/routes'
export function helpShare(from: string, ref?: string) {
  return from === 'button' && ref && /^[0-9a-f]{48}$/.test(ref) ? helpPath(ref) : '/pages/home/index'
}
