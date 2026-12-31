import { Input, View } from '@tarojs/components'
import { ChangeReview } from '../../components/ChangeReview'
import { feedback, claimNotice } from '../../services/activity/client'
import { HomePlans } from '../../components/HomePlans'
import { useContext, useEffect, useRef, useState } from 'react'
import Taro, { useRouter } from '@tarojs/taro'
import type { ClaimPlan, Output } from '@orange/contracts'
import { bus, switchActor } from '../../services'
import { SessionContext } from '../../services/session'
import { newId, selectHome } from '../../services/write'
import { ClassView } from './view'

export default function ClassPage() {
  const { ref = '' } = useRouter().params
  const { session, error, reload } = useContext(SessionContext)
  const [card, show] = useState<Output<'class.open'>>()
  const [alias, name] = useState('')
  const [info, details] = useState<Output<'class.claimInfo'>>()
  const [failed, fail] = useState(false)
  const [attempt, retry] = useState(0)
  const [busy, wait] = useState(false)
  const [plans, setPlans] = useState<ClaimPlan[]>([])
  const op = useRef(newId())
  const home = () => Taro.reLaunch({ url: '/pages/home/index' })
  useEffect(() => {
    if (!session) return
    let active = true
    fail(false)
    show(undefined)
    details(undefined)
    Promise.all([
      bus.call('class.open', { classRef: ref }),
      bus.call('class.claimInfo', { familyId: session.familyId, classRef: ref }).catch((e) => {
        if (e?.code === 'UNAVAILABLE') return undefined
        throw e
      })
    ]).then(
      ([result, state]) => {
        if (active) {
          show(state ? { ...result, claimed: ['current', 'older', 'newer'].includes(state.state) } : result)
          details(state)
          if (state?.resume) {
            op.current = state.resume.operationId
            setPlans(state.resume.plans ?? [])
            name(state.resume.alias ?? '')
          }
        }
      },
      () => {
        if (active) fail(true)
      }
    )
    return () => {
      active = false
    }
  }, [session, ref, attempt])

  async function claim() {
    if (!session || busy || (info?.state === 'creating' && !info.canResume)) return
    wait(true)
    fail(false)
    try {
      const result = await bus.call('checklist.claim', {
        familyId: session.familyId,
        classRef: ref,
        operationId: op.current,
        ...(info ? feedback(info, alias) : {}),
        plans: info?.resume?.plans ?? (info?.resume ? undefined : plans)
      })
      if (result.state === 'ready') await home()
      else fail(true)
    } catch {
      const state = await bus
        .call('class.claimInfo', { familyId: session.familyId, classRef: ref })
        .catch(() => undefined)
      if (state && ['current', 'newer', 'older'].includes(state.state)) {
        await home()
        return
      }
      fail(true)
    } finally {
      wait(false)
    }
  }
  async function changeFamily(index: number) {
    const familyId = session?.familyIds[index]
    if (!familyId || busy || session?.familyId === familyId) return
    wait(true)
    try {
      await selectHome(bus, familyId)
      show(undefined)
      setPlans([])
      reload()
      await Taro.reLaunch({ url: '/pages/class/index?ref=' + encodeURIComponent(ref) })
    } catch {
      fail(true)
    } finally {
      wait(false)
    }
  }
  function select(index: number) {
    show(undefined)
    setPlans([])
    switchActor(index)
    reload()
    Taro.reLaunch({ url: '/pages/class/index?ref=' + encodeURIComponent(ref) })
  }
  return (
    <ClassView
      family={session}
      changeFamily={changeFamily}
      plans={
        session &&
        card &&
        (info?.state === 'newer' && info.copyId ? (
          <ChangeReview
            session={session}
            input={{ copyId: info.copyId, familyId: session.familyId, classRef: ref }}
            applied={() => retry((n) => n + 1)}
          />
        ) : (
          !card.claimed && (
            <View>
              {info?.feedbackMode === 'first' && (
                <View className="sheet">
                  <View className="hint">{claimNotice}</View>
                  <Input
                    className="claim-alias"
                    placeholder="本次称呼（选填）"
                    maxlength={16}
                    value={alias}
                    disabled={busy || !!info.resume}
                    onInput={(e) => {
                      name(e.detail.value)
                      op.current = newId()
                    }}
                  />
                </View>
              )}
              {info?.state === 'creating' && !info.canResume && (
                <View className="hint">家人正在领取，请稍后刷新。</View>
              )}
              <HomePlans
                title={card.list.title}
                key={session.familyId}
                familyId={session.familyId}
                items={card.list.items}
                plans={plans}
                disabled={busy || !!info?.resume}
                change={(next) => {
                  setPlans(next)
                  op.current = newId()
                }}
              />
            </View>
          )
        ))
      }
      info={info}
      card={card}
      actor={session?.actorId}
      home={home}
      select={select}
      failed={failed || error}
      retry={() => (error ? reload() : retry(attempt + 1))}
      busy={busy}
      claim={claim}
    />
  )
}
