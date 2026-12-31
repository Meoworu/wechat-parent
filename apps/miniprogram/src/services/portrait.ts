import type { Portrait } from '@orange/contracts'

const relatives = new Map<string, Portrait>([
  ['爸爸', 'dad'],
  ['爸', 'dad'],
  ['父亲', 'dad'],
  ['老爸', 'dad'],
  ['爹地', 'dad'],
  ['妈妈', 'mom'],
  ['妈', 'mom'],
  ['母亲', 'mom'],
  ['老妈', 'mom'],
  ['妈咪', 'mom'],
  ['爷爷', 'grandpa'],
  ['奶奶', 'grandma'],
  ['外公', 'granddad'],
  ['姥爷', 'granddad'],
  ['外婆', 'granny'],
  ['姥姥', 'granny'],
  ['舅舅', 'uncle'],
  ['叔叔', 'uncle'],
  ['伯伯', 'uncle'],
  ['姑姑', 'aunt'],
  ['阿姨', 'aunt'],
  ['姨妈', 'aunt'],
  ['小姨', 'aunt']
])
const kids = new Map<string, Portrait>([
  ['儿子', 'boy'],
  ['哥哥', 'boy'],
  ['弟弟', 'boy'],
  ['女儿', 'girl'],
  ['姐姐', 'girl'],
  ['妹妹', 'girl'],
  ['宝宝', 'baby'],
  ['小宝', 'baby'],
  ['二宝', 'baby']
])

export function portrait(name: string, child = false, chosen?: string | null) {
  return chosen || (child ? (kids.get(name.trim()) ?? 'kid') : (relatives.get(name.trim()) ?? 'friend'))
}

export function squareCrop(width: number, height: number) {
  const side = Math.min(width, height)
  if (!Number.isFinite(width + height) || side <= 0) throw Error('Invalid size')
  return [(width - side) / 2, (height - side) / 2, side, side] as const
}
