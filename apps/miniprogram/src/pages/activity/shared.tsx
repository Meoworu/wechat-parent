import { useContext, useEffect, useRef, useState } from 'react'
import Taro, { useDidShow, useDidHide } from '@tarojs/taro'
import { Input, Button, View } from '@tarojs/components'
import { CommandError, type PublicFields } from '@orange/contracts'
import { privateMenu } from '../../services/share'
import { bus } from '../../services'
import { SessionContext, scopeKey } from '../../services/session'
import './style.scss'
export const route = (name: string, ref: string) =>
  '/pages/activity/' + name + '?ref=' + encodeURIComponent(ref)
export const go = (name: string, ref: string) => Taro.navigateTo({ url: route(name, ref) })
export const detail = (d: Pick<PublicFields, 'date' | 'time' | 'place'>) =>
  d.date + ' ' + d.time + ' · ' + d.place
export function Facts({ d }: { d: PublicFields }) {
  return (
    <View className="act-facts">
      <View className="section content-title">{d.title}</View>
      <View className="act-time">
        {d.date}　{d.time} 集合
      </View>
      <View>{d.place}</View>
      <View className="hint">
        {d.hostAlias} 发起{d.description ? ' · ' + d.description : ''}
      </View>
    </View>
  )
}
export function Fields({
  value,
  change,
  all
}: {
  value: PublicFields
  change: (s: PublicFields) => void
  all?: boolean
}) {
  const labels = {
    title: '活动名称',
    date: '日期（年-月-日）',
    time: '时间（时:分）',
    place: '集合地点',
    hostAlias: '公开称呼',
    description: '说明（选填）'
  }
  return (
    <View>
      {(Object.keys(labels) as (keyof PublicFields)[])
        .filter((k) => all || k === 'hostAlias' || k === 'description')
        .map((k) => (
          <View className="act-field" key={k}>
            {labels[k]}
            <Input
              className={'act-input act-' + k}
              value={value[k] ?? ''}
              aria-label={labels[k]}
              cursorSpacing={90}
              maxlength={k === 'description' ? 300 : k === 'hostAlias' ? 16 : k === 'title' ? 80 : 120}
              placeholder={'填写' + labels[k]}
              onInput={(e) =>
                change({ ...value, [k]: e.detail.value || (k === 'description' ? undefined : '') })
              }
            />
          </View>
        ))}
    </View>
  )
}
export function message(e: unknown) {
  return (
    (
      {
        STALE_VERSION: '内容有变化，请重新核对。',
        REQUEST_CHANGED: '活动已变，请返回查看。',
        REVIEW_REQUIRED: '请核对时间地点，去掉家人称呼和联系方式。',
        FORBIDDEN: '请核对家庭和权限。',
        INVALID_INPUT: '请检查填写的内容。',
        LINK_UNAVAILABLE: '邀请已失效。',
        CHECK_STATUS: '结果还没取回，请重新查看。',
        OFFLINE: '网络不太好，请重试。'
      } as Record<string, string>
    )[(e as CommandError)?.code] ?? '暂时查不到，请稍后重试。'
  )
}
export function useWork() {
  const [busy, wait] = useState(false),
    [error, warn] = useState(''),
    lock = useRef(false)
  async function run(fn: () => Promise<unknown>) {
    if (lock.current) return
    lock.current = true
    wait(true)
    warn('')
    try {
      await fn()
    } catch (e) {
      warn(message(e))
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return { run, busy, error, warn }
}
export function useRead<T>(read: () => Promise<T>, key = '', poll = false) {
  const { session, reload } = useContext(SessionContext)
  const [data, set] = useState<T>(),
    [error, warn] = useState('')
  const [tick, retry] = useState(0)
  const hidden = useRef(false),
    seq = useRef(0)
  const refresh = () => retry((n) => n + 1)
  useDidShow(() => {
    privateMenu()
    if (hidden.current) {
      hidden.current = false
      refresh()
    }
  })
  useDidHide(() => {
    hidden.current = true
    seq.current++
    set(undefined)
  })
  const scope = session ? scopeKey(session) : ''
  useEffect(() => {
    const n = ++seq.current
    let timer: ReturnType<typeof setTimeout>
    const current = () => n === seq.current && !hidden.current
    async function pull() {
      try {
        if (!current()) return
        if (scope && scope !== scopeKey(await bus.call('session.open', {}))) {
          if (current()) {
            set(undefined)
            reload()
          }
          return
        }
        if (!current()) return
        const value = await read()
        if (!current()) return
        set(value)
        warn('')
        if (poll) timer = setTimeout(pull, 2000)
      } catch (e) {
        if (current()) {
          set(undefined)
          warn(message(e))
        }
      }
    }
    set(undefined)
    warn('')
    void pull()
    return () => {
      seq.current++
      clearTimeout(timer)
    }
  }, [key, scope, tick])
  const fallback = error ? (
    <View className="sheet problem">
      {error}
      <Button className="action secondary act-retry" onClick={refresh}>
        重新查看
      </Button>
    </View>
  ) : (
    <View className="hint">核对中…</View>
  )
  return { data, refresh, fallback }
}
