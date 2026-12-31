import { useContext, useState, useEffect, useRef } from 'react'
import Taro, { useRouter } from '@tarojs/taro'
import { Button, View, Input } from '@tarojs/components'
import { type Roster, type ActivityOpen, CommandError } from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { SessionContext } from '../../services/session'
import { familyName } from '../../services/roster'
import { bus } from '../../services'
import { operationFor, newId } from '../../services/write'
import { link } from '../../services/activity/join'
import { partyCount, responseLabel } from '../../services/activity/share'
import { useRead, useWork, Facts } from './shared'
export default function Reply() {
  const { ref = '', no } = useRouter().params
  const { data, fallback } = useRead(() => bus.call('activity.open', { ref }), ref)
  return (
    <Sheet title={no ? '不参加' : '参加活动'}>
      {data ? (
        data.status === 'open' ? (
          <Form first={data} token={ref} yes={!no} />
        ) : (
          <View className="sheet">报名已结束</View>
        )
      ) : (
        fallback
      )}
    </Sheet>
  )
}
function Form({ token, yes, first }: { token: string; yes: boolean; first: ActivityOpen }) {
  const { session, directory } = useContext(SessionContext)
  const [a, replace] = useState(first),
    r = first.myResponse
  const [alias, name] = useState(r?.alias ?? '')
  const [plus, adults] = useState(Math.max(0, (r?.adults ?? 1) - 1)),
    [kids, children] = useState(r?.children ?? 0)
  const [roster, set] = useState<Roster>(),
    [chosen, pick] = useState<string[]>([])
  const [both, toggle] = useState(false),
    [saved, done] = useState(false)
  const op = useRef(operationFor()),
    { run, error, busy, warn } = useWork()
  const familyId = session?.familyId
  useEffect(() => {
    let active = true
    if (yes && familyId)
      void bus.call('family.roster', { familyId }).then(
        (v) => {
          if (active) set(v)
        },
        () => {}
      )
    return () => {
      active = false
    }
  }, [familyId])
  const people = [
    ...(roster?.caregivers ?? [])
      .filter((c) => c.memberRef !== session?.actorId)
      .map((c) => ({ id: 'a' + c.caregiverId, label: c.displayName ?? c.label })),
    ...(roster?.children ?? []).map((c) => ({ id: 'c' + c.childId, label: c.nickname }))
  ]
  const count = partyCount(
    chosen.filter((x) => x[0] === 'a'),
    chosen.filter((x) => x[0] === 'c'),
    plus,
    kids
  )
  function submit() {
    return run(async () => {
      let open = a
      if (!saved) {
        const x = {
          ref: token,
          alias,
          choice: yes ? ('yes' as const) : ('no' as const),
          arrangementRevision: a.arrangementRevision,
          expectedResponseVersion: a.myResponse?.responseVersion ?? 0,
          ...(yes ? count : {})
        }
        const operationId = op.current(x)
        try {
          open = await bus.call('activity.reply', { ...x, operationId })
        } catch (e) {
          if ((e as CommandError).code === 'STALE_VERSION') {
            const latest = await bus.call('activity.open', { ref: token })
            if (latest.version !== a.version) throw new CommandError('REQUEST_CHANGED')
            replace(latest)
            warn('当前记录为“' + responseLabel(latest) + '”。继续会以本次填写为准。')
            return
          }
          if ((e as CommandError).code !== 'CHECK_STATUS') throw e
          const state = await bus.call('activity.status', { ref: token, originalOperationId: operationId })
          if (!state.recorded) throw e
          open = await bus.call('activity.open', { ref: token })
        }
        if (
          open.myResponse?.responseVersion !== x.expectedResponseVersion + 1 ||
          open.myResponse.pending ||
          open.status !== 'open'
        )
          throw new CommandError('REQUEST_CHANGED')
        replace(open)
        done(true)
      }
      if (yes && both && familyId) {
        const target = { targetKind: 'family' as const, familyId }
        try {
          const state = await bus.call('activity.status', { ref: token, ...target })
          if (state.outdated) {
            warn('已报名，返回邀请核对新旧安排。')
            return
          }
          if (!state.joined) await link(bus, open, token, target, state, newId(), 'join')
        } catch {
          warn('已报名，日程还没加上。')
          return
        }
      }
      await Taro.navigateBack()
    })
  }
  return (
    <View className="sheet act-block">
      <Facts d={a.detail} />
      <View className="act-field">
        本次称呼
        <Input
          className="act-input act-alias"
          disabled={saved}
          aria-label="本次称呼"
          placeholder="怎么称呼你"
          value={alias}
          maxlength={16}
          onInput={(e) => name(e.detail.value)}
        />
      </View>
      {yes && !saved && (
        <>
          {!!people.length && (
            <>
              <View className="hint">同行家人（仅在本机计数）</View>
              <View className="act-options">
                {people.map((p) => (
                  <View
                    className={'act-chip act-person' + (chosen.includes(p.id) ? ' selected' : '')}
                    aria-role="checkbox"
                    aria-checked={chosen.includes(p.id)}
                    key={p.id}
                    onClick={() =>
                      pick(chosen.includes(p.id) ? chosen.filter((x) => x !== p.id) : [...chosen, p.id])
                    }
                  >
                    {p.label}
                  </View>
                ))}
              </View>
            </>
          )}
          {['其他大人', '其他孩子'].map((v, i) => {
            const n = i ? kids : plus,
              change = i ? children : adults
            return (
              <View className="act-counter" key={v}>
                {v}
                <View className="act-options">
                  <View
                    className="link"
                    aria-role="button"
                    aria-label={'减少' + v}
                    onClick={() => change(Math.max(0, n - 1))}
                  >
                    −
                  </View>
                  {n}
                  <View
                    className="link act-plus"
                    aria-role="button"
                    aria-label={'增加' + v}
                    onClick={() => change(n + 1)}
                  >
                    ＋
                  </View>
                </View>
              </View>
            )
          })}
          <View className="section">
            含我共 {count.adults} 大 {count.children} 小
          </View>
          <View className="hint">同行人请只由一人填报。</View>
          {session && (
            <View
              className={'act-both act-chip' + (both ? ' selected' : '')}
              aria-role="checkbox"
              aria-checked={both}
              onClick={() => toggle(!both)}
            >
              {both ? '已选 · ' : '○ '}同时加入我家待办
            </View>
          )}
          {both && session && (
            <View className="hint">
              {familyName(session, session.familyId, directory)}的家人都能看到以上活动安排。
            </View>
          )}
        </>
      )}
      {!yes && r?.choice === 'yes' && (
        <View className="hint">确认后将解除你的日程关联，手机日历请自行删除。</View>
      )}
      <View className="hint">发起人会看到你的本次称呼、回复、人数和是否已加入家庭待办。</View>
      {error && <View className="problem">{error}</View>}
      <Button className="action act-submit" disabled={busy || !alias.trim()} onClick={submit}>
        {saved ? '只重试加入日程' : yes ? '确认参加' : '确认不参加'}
      </Button>
    </View>
  )
}
