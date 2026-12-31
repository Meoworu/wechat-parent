import { useDidShow } from '@tarojs/taro'
import { syncHistory } from './services/chat/local'
import { sweepAudio } from './services/chat/media'
import { useState, useEffect, useCallback, useRef, type PropsWithChildren } from 'react'
import type { Session } from '@orange/contracts'
import { openSession, bus } from './services'
import { SessionContext } from './services/session'
import { aiHandoff } from './services/ai-handoff'
import './app.scss'

declare const wx: Parameters<typeof aiHandoff.listen>[0]
if (__WECHAT_AI__ && typeof wx !== 'undefined') {
  aiHandoff.listen(wx)
}

export default function App({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session>()
  const [directory, setDirectory] = useState<import('@orange/contracts').FamilySummary[]>()
  const requestId = useRef(0)
  const refreshDirectory = useCallback(() => {
    if (!session) return
    const id = ++requestId.current
    bus.call('family.directory', { familyId: session.familyId }).then(
      (rows) => {
        if (id === requestId.current)
          setDirectory((old) => (JSON.stringify(old) === JSON.stringify(rows) ? old : rows))
      },
      () => {
        if (id === requestId.current) setDirectory(undefined)
      }
    )
  }, [session])
  useEffect(refreshDirectory, [refreshDirectory])
  const [error, setError] = useState(false)
  const seq = useRef(0)
  const opened = useRef(false)
  const reload = useCallback(() => {
    // 首次登录失败可在接力有效期内重试。已绑定的会话一旦切换，立即丢弃旧事件。
    if (opened.current) aiHandoff.reset()
    const request = ++seq.current
    requestId.current++
    setDirectory(undefined)
    setSession(undefined)
    setError(false)
    openSession().then(
      (value) => {
        if (request === seq.current) {
          opened.current = true
          setSession(value)
        }
      },
      () => {
        if (request === seq.current) setError(true)
      }
    )
  }, [])
  useEffect(reload, [reload])
  useDidShow(() => {
    sweepAudio()
    if (session) void syncHistory()
  })
  useEffect(() => {
    if (!session) return
    void syncHistory(session)
    const timer = setInterval(() => void syncHistory(), 60000)
    return () => clearInterval(timer)
  }, [session])
  useEffect(() => {
    sweepAudio()
    const timer = setInterval(() => sweepAudio(), 60000)
    return () => clearInterval(timer)
  }, [])
  return (
    <SessionContext.Provider value={{ session, error, reload, directory, refreshDirectory }}>
      {children}
    </SessionContext.Provider>
  )
}
