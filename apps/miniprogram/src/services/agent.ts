import { useDidShow } from '@tarojs/taro'
import type { Memory, Roster, Update } from '@orange/contracts'
import { SessionContext } from './session'
import { newId } from './write'

import { useEffect, useState, useRef, useContext } from 'react'
import { pending, type AgentDraft, type Fact, type PreviewDecision, type Range } from '@orange/contracts'
import { bus } from './index'

export const kindNames = {
  pickup: '接回',
  dropoff: '送出',
  clothing: '穿着检查',
  items: '物品检查',
  receipt: '回执',
  homework: '作业检查'
}
export const bandNames = { morning: '早晨', day: '日间', afternoon: '下午', evening: '晚上', night: '夜间' }
export const dayNames = { weekday: '工作日', weekend: '周末' }
export const describeRange = (s: Range) =>
  dayNames[s.dayKind] + bandNames[s.timeBand] + ' · ' + kindNames[s.taskKind]
export function factDraft(f: Fact): AgentDraft {
  return {
    title: f.title,
    pending: !!pending(f),
    homeSchedule:
      f.date && f.time && f.kind !== 'deadline'
        ? { precision: 'minute', date: f.date, time: f.time }
        : undefined
  }
}
export function usePreview(familyId: string, draft: AgentDraft, taskId?: string) {
  const { session } = useContext(SessionContext)
  const [visit, refresh] = useState(0)
  useDidShow(() => refresh((v) => v + 1))
  const key = JSON.stringify({
    familyId,
    draft,
    taskId,
    visit,
    actor: session?.actorId,
    generation: session?.membershipGeneration
  })
  const [reply, set] = useState<{ key: string; value: PreviewDecision }>()
  useEffect(() => {
    if (!draft.title.trim() || session?.familyId !== familyId) return
    let active = true
    const timer = setTimeout(() => {
      bus.call('assignment.preview', taskId ? { familyId, taskId } : { familyId, draft }).then(
        (value) => {
          if (active) set({ key, value })
        },
        () => {
          if (active) set(undefined)
        }
      )
    }, 120)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [key])
  return reply?.key === key ? reply.value : undefined
}

export function useMemory() {
  const { session } = useContext(SessionContext)
  const [data, set] = useState<{ memory: Memory; roster: Roster; key: string }>()
  const [error, warn] = useState('')
  const [notice, notify] = useState('')
  const key = JSON.stringify([session?.familyId, session?.actorId, session?.membershipGeneration])
  const seq = useRef(0)
  const saving = useRef(false)
  const current = data?.key === key ? data : undefined
  async function refresh() {
    if (!session) return
    const request = ++seq.current
    const input = { familyId: session.familyId }
    try {
      const [memory, roster] = await Promise.all([
        bus.call('memory.explain', input),
        bus.call('family.roster', input)
      ])
      if (request === seq.current) {
        set({ memory, roster, key })
        warn('')
      }
    } catch {
      if (request === seq.current) {
        set(undefined)
        warn('暂时无法查看，点此重试')
      }
    }
  }
  useEffect(() => {
    void refresh()
    return () => {
      seq.current++
    }
  }, [key])
  useDidShow(() => {
    void refresh()
  })
  async function write(fn: (x: Update) => Promise<void>, message = '已保存') {
    if (!session || !current || saving.current) return
    saving.current = true
    notify('')
    try {
      await fn({ familyId: session.familyId, operationId: newId(), expectedVersion: current.memory.revision })
      notify(message)
      await refresh()
    } catch {
      await refresh()
      warn('请核对最新设置后重试')
    } finally {
      saving.current = false
    }
  }
  return { session, current, write, refresh, error, notice }
}
import { useDidHide } from '@tarojs/taro'
import { familyNow } from './index'
import type { FollowResult, TaskView } from '@orange/contracts'
function currentWindow(task: TaskView) {
  const { date, time } = task.sourceFacts ?? {}
  if (!date || !time) return ''
  const midnight = Date.parse(date + 'T00:00:00+08:00'),
    now = familyNow()
  if (now < midnight - 21600000 || now >= Date.parse(date + 'T' + time + ':00+08:00')) return ''
  return now < midnight ? 'eve' : 'morning'
}
export function useFollow(task: TaskView, detail: boolean) {
  const { session } = useContext(SessionContext)
  const [visit, show] = useState(0),
    [retry, reload] = useState(0)
  const [result, set] = useState<FollowResult>(),
    [failed, fail] = useState(false)
  const [windowName, tick] = useState(() => currentWindow(task))
  const visible = useRef(true),
    manual = useRef(false)
  useDidShow(() => {
    visible.current = true
    tick(currentWindow(task))
    show((n) => n + 1)
  })
  useDidHide(() => {
    visible.current = false
  })
  const version = JSON.stringify([
    task.taskId,
    task.version,
    task.assignmentVersion,
    task.checklist?.map((c) => c.doneVersion),
    session?.actorId,
    session?.familyId,
    session?.membershipGeneration
  ])
  useEffect(() => {
    const timer = setInterval(() => {
      if (visible.current) tick(currentWindow(task))
    }, 30000)
    return () => clearInterval(timer)
  }, [version])
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout> | undefined
    const { familyId, copyId } = task
    if (!session || familyId !== session.familyId || !copyId || (!detail && !windowName)) {
      set(undefined)
      return
    }
    const request = async () => {
      if (!active || !visible.current) return
      const retry = manual.current
      manual.current = false
      try {
        const r = await bus.call('preparation.check', { familyId, copyId, retry })
        if (active && visible.current) {
          fail(false)
          set(r)
          if (r.state === 'running') timer = setTimeout(request, 4000)
        }
      } catch {
        if (active) {
          fail(true)
          set(undefined)
        }
      }
    }
    void request()
    return () => {
      active = false
      if (timer) clearTimeout(timer)
    }
  }, [version, visit, retry, windowName, detail])
  return {
    result,
    failed,
    retry: () => {
      manual.current = true
      reload((n) => n + 1)
    }
  }
}
