import { useEffect, useRef, useState } from 'react'
import Taro, { useDidHide, useDidShow } from '@tarojs/taro'
import { CommandError } from '@orange/contracts'

// 同一页面的重试、网络变化和退后台都会淘汰旧读取。
export function useLive<T>(read: () => Promise<T>, ttl?: (value: T) => number | undefined) {
  const [value, set] = useState<T>()
  const [error, fail] = useState('')
  const seq = useRef(0),
    shown = useRef(true),
    online = useRef(true)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const pending = useRef(false)
  function clear() {
    seq.current++
    pending.current = false
    clearTimeout(timer.current)
    set(undefined)
  }
  async function refresh() {
    if (!shown.current || !online.current) return
    const n = ++seq.current
    pending.current = true
    const start = Date.now()
    try {
      const v = await read()
      if (n !== seq.current) return
      const ms = ttl?.(v)
      clearTimeout(timer.current)
      if (ms !== undefined) {
        const left = ms - (Date.now() - start)
        if (left <= 0) {
          clear()
          fail('本次已结束')
          return
        }
        timer.current = setTimeout(
          () => {
            clear()
            fail('本次已结束')
          },
          Math.min(left, 2147483647)
        )
      }
      set(v)
      fail('')
    } catch (e) {
      if (n !== seq.current) return
      clear()
      fail(
        e instanceof CommandError && e.code === 'OFFLINE'
          ? '网络未连接，请联网后重试'
          : '本次已结束或安排有变，请重新核对'
      )
    } finally {
      if (n === seq.current) pending.current = false
    }
  }
  function network({ isConnected }: { isConnected: boolean }) {
    online.current = isConnected
    if (!isConnected) {
      clear()
      fail('网络未连接，请联网后重试')
    } else refresh()
  }
  function show() {
    shown.current = true
    const n = ++seq.current
    Taro.getNetworkType().then(
      ({ networkType }) => {
        if (n === seq.current) network({ isConnected: networkType !== 'none' })
      },
      () => {
        if (n === seq.current) network({ isConnected: false })
      }
    )
  }
  useDidHide(() => {
    shown.current = false
    clear()
  })
  useDidShow(show)
  useEffect(() => {
    show()
    Taro.onNetworkStatusChange(network)
    const id = setInterval(() => {
      if (!pending.current) refresh()
    }, 3500)
    return () => {
      shown.current = false
      seq.current++
      clearTimeout(timer.current)
      clearInterval(id)
      Taro.offNetworkStatusChange(network)
    }
  }, [])
  return { value, error, refresh, clear, retry: show }
}
