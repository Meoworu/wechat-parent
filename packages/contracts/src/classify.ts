import type { Kind } from './agent'
export function classify(title: string): Kind {
  const action = title.replace(
    /发送|传送|推送|递送|赠送|接收|接到通知|连接|链接|对接|接种|接力|接受|接口/g,
    ''
  )
  if (/接送|送.*接|接.*送/.test(action)) return 'transport'
  if (/接/.test(action)) return 'pickup'
  if (/送(?!达通知)|上学途中/.test(action)) return 'dropoff'
  const matches = (
    [
      ['clothing', /校服|穿着|穿好/],
      ['items', /书包|水壶|物品|带好|准备文具/],
      ['receipt', /回执/],
      ['homework', /作业/]
    ] as const
  ).filter(([, pattern]) => pattern.test(title))
  return matches.length === 1 ? matches[0][0] : 'other'
}
