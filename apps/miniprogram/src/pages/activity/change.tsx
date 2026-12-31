import { SessionContext } from '../../services/session'
import { proposed } from '../../services/chat/management'
import { useContext, useRef, useState } from 'react'
import Taro, { useRouter } from '@tarojs/taro'
import { View, Button } from '@tarojs/components'
import { type ActivityState, type ActivityReview, CommandError } from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { bus } from '../../services'
import { operationFor } from '../../services/write'
import { Facts, Fields, useRead, useWork } from './shared'
export default function Change() {
  const { ref = '', cancel } = useRouter().params
  const { data: a, fallback } = useRead(() => bus.call('activity.status', { ref }), ref)
  return (
    <Sheet title={cancel ? '取消活动' : '修改活动'}>
      {a ? (
        a.host && a.status === 'open' ? (
          <Form a={a} cancel={!!cancel} />
        ) : (
          <View className="sheet">当前不能修改</View>
        )
      ) : (
        fallback
      )}
    </Sheet>
  )
}
function Form({ a, cancel }: { a: ActivityState; cancel: boolean }) {
  const { session } = useContext(SessionContext)
  const { proposal } = useRouter().params
  const [d, set] = useState({ ...a.detail!, ...proposed(session, a, proposal) }),
    [p, review] = useState<ActivityReview>()
  const op = useRef(operationFor()),
    { busy, error, run } = useWork()
  const base = { activityId: a.activityId!, expectedVersion: a.version!, familyId: a.organizerFamilyId }
  function submit(keep = false) {
    return run(async () => {
      if (!p) {
        review(
          await bus.call(
            'activity.changePreview',
            cancel ? { ...base, intent: 'cancel' } : { ...base, intent: 'change', publicFields: d }
          )
        )
        await Taro.pageScrollTo({ scrollTop: 0, duration: 150 })
        return
      }
      const input = { ...base, reviewRef: p.reviewRef },
        operationId = op.current([input, keep])
      try {
        if (cancel) await bus.call('activity.cancel', { ...input, operationId })
        else
          await bus.call('activity.confirmChange', {
            ...input,
            operationId,
            decisions: keep ? 'keep' : 'apply'
          })
      } catch (e) {
        if ((e as CommandError).code !== 'CHECK_STATUS') {
          review(undefined)
          throw e
        }
        const result = await bus.call('activity.status', {
          activityId: base.activityId,
          originalOperationId: operationId
        })
        if (!result.recorded) throw e
      }
      await Taro.navigateBack()
    })
  }
  return (
    <View className="sheet act-block">
      {p || cancel ? (
        <>
          <View className="hint">原安排</View>
          <Facts d={a.detail!} />
        </>
      ) : (
        <Fields value={d} change={set} all />
      )}
      {p?.after && (
        <>
          <View className="hint">新安排</View>
          <Facts d={p.after} />
        </>
      )}
      {p && (
        <>
          <View className="act-line">
            {cancel
              ? '取消后不能恢复，原邀请不再接受报名。'
              : p.important
                ? p.pending + ' 份报名需要重新确认'
                : '已报名人数不变'}
          </View>
          <View className="hint">
            {p.sync ? '同步更新原家庭安排，保留私人时间和进度。' : '仅更新公开活动。'}
            {p.important && '旧提醒和帮忙将失效，请检查手机日历。'}
          </View>
        </>
      )}
      {error && <View className="problem">{error}</View>}
      <Button className="action act-confirm" disabled={busy} onClick={() => submit()}>
        {p ? (cancel ? '确认取消活动' : '确认修改') : '核对影响'}
      </Button>
      {p?.conflict && !cancel && (
        <Button className="action secondary" disabled={busy} onClick={() => submit(true)}>
          保留家庭标题并更新
        </Button>
      )}
      <View className="link" onClick={() => (p ? review(undefined) : Taro.navigateBack())}>
        返回
      </View>
    </View>
  )
}
