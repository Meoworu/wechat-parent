import { ActionIcon } from '../../components/ActionIcon'
import { useEffect, useRef, useState } from 'react'
import { View, Button, Textarea, Picker } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { type TaskRef, type Output, CommandError, transport } from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { goBack } from '../../components/PageHeader'
import { bus, rememberCard, simulate, helpLabels } from '../../services'
import { newId } from '../../services/write'
import { SummaryCard } from './summary'
import { helpPath } from './routes'
import cover from '../../assets/orange.png'

type Prepared = Output<'help.prepare'>
export function Preview({ target, activated }: { target: TaskRef; activated: (ref: string) => void }) {
  const [ready, done] = useState(false)
  const [data, set] = useState<Prepared>()
  const [note, edit] = useState('')
  const [until, limit] = useState('')
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const [resend, mark] = useState(false)
  const [attempt, retry] = useState(0)
  const lock = useRef(false)
  const pending = useRef<string>()
  const [checking, check] = useState(false)
  useEffect(() => {
    let active = true
    async function prepare() {
      const list = await bus.call('schedule.list', { familyId: target.familyId })
      if (!('groups' in list)) return
      const task = list.groups.flatMap((g) => g.tasks).find((t) => t.taskId === target.taskId)
      if (!task) throw new Error()
      if (task.done || (!task.homeSchedule?.date && !task.sourceFacts?.date))
        throw new CommandError('REVIEW_REQUIRED')
      const p = await bus.call('help.prepare', {
        ...target,
        operationId: newId(),
        expectedVersion: task.version,
        instruction: ''
      })
      if (!active) return
      mark(!!task.handoffId)
      set(p)
      edit(p.instruction)
      warn('')
    }
    prepare().catch((e) => {
      if (active)
        warn(
          e instanceof CommandError && e.code === 'REVIEW_REQUIRED'
            ? '请先补好日期，接送还要有具体时间。已完成或过时的待办不能分享。'
            : '请返回待办核对最新安排，或点此重试'
        )
    })
    return () => {
      active = false
    }
  }, [attempt])
  if (ready)
    return (
      <Sheet title="请人帮忙">
        <View className="sheet help-form">
          <View className="section">已发起，等人回应</View>
          <View className="hint">请主动转发给对方。家人核实前，原安排不变。</View>
          <Button className="action" openType="share">
            <ActionIcon name="share" />
            分享给微信好友
          </Button>
          <View className="link center" onClick={goBack}>
            返回待办
          </View>
        </View>
      </Sheet>
    )
  if (!data)
    return (
      <Sheet title="请人帮忙">
        <View className="sheet inline-error" onClick={() => retry(attempt + 1)}>
          {error || '正在核对…'}
        </View>
      </Sheet>
    )
  const p = data
  const accessUntil = until
    ? Date.parse(p.summary.taskAt.slice(0, 10) + 'T' + until + ':00+08:00')
    : undefined
  const valid = !accessUntil || accessUntil >= Date.parse(p.summary.respondUntil)
  const summary = accessUntil
    ? { ...p.summary, accessUntil: p.summary.taskAt.slice(0, 10) + 'T' + until + ':00+08:00' }
    : p.summary
  async function share() {
    if (lock.current || !valid) return
    lock.current = true
    wait(true)
    warn('')
    try {
      if (checking && pending.current) {
        const state = await bus.call('help.status', { ...target, operationId: pending.current })
        if (state.recorded) {
          rememberCard(target, p.previewRef)
          if (!__MOCK__) {
            activated(p.previewRef)
            done(true)
            check(false)
          } else goBack()
          return
        }
        check(false)
      }
      const prepared =
        note.trim() === p.instruction && summary.accessUntil === p.summary.accessUntil
          ? p
          : await bus.call('help.prepare', {
              ...target,
              operationId: newId(),
              expectedVersion: p.version,
              instruction: note,
              accessUntil
            })
      set(prepared)
      pending.current ??= newId()
      const { ref } = await bus.call('help.activate', {
        previewRef: prepared.previewRef,
        expectedVersion: prepared.version,
        operationId: pending.current
      })
      const card = { title: '请帮个忙 · 只办这一次', imageUrl: cover, path: helpPath(ref) }
      rememberCard(target, ref)
      if (!__MOCK__) {
        activated(ref)
        done(true)
        return
      }
      simulate.start(ref)
      Taro.redirectTo({ url: card.path }).catch(() => simulate.consume(ref))
    } catch (e) {
      if (pending.current && (checking || (e instanceof CommandError && e.code === 'CHECK_STATUS'))) {
        check(true)
        warn('正在核对，请联系对方')
      } else {
        pending.current = undefined
        warn('暂时没能分享，请检查网络或返回待办核对安排。')
      }
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return (
    <Sheet title="请人帮忙">
      <View className="sheet help-form">
        <View className="section">收卡人可见</View>
        <SummaryCard data={summary} />
        {!resend && p.summary.taskAt.length > 10 && (
          <Picker
            mode="time"
            disabled={busy || checking}
            value={until || '23:59'}
            start={p.summary.respondUntil.slice(11, 16)}
            onChange={(e) => limit(e.detail.value)}
          >
            <View className="select-line">
              办理截止<View className="choice">{until || '当天结束'}</View>
            </View>
          </Picker>
        )}
        {until && !checking && (
          <View className="link" onClick={() => limit('')}>
            恢复到当天结束
          </View>
        )}
        {!valid && <View className="problem">办理截止不能早于回应截止</View>}
        <View className="section">确认后仅接手人可见</View>
        {resend ? (
          <View>{note || '没有补充说明'}</View>
        ) : (
          <View className="writing compact">
            <Textarea
              aria-label="仅接手人可见的说明"
              maxlength={180}
              disabled={busy || checking}
              value={note}
              placeholder="只写这次需要的说明，别填孩子姓名或电话"
              onInput={(e) => edit(e.detail.value)}
            />
          </View>
        )}
        <View className="hint">
          收回后对方不能再查看，已保存的内容无法收回。{transport(summary.kind) && '接送仍需按学校要求核验。'}
        </View>
        <View className="problem">家人核实并确认接手前，原安排不变。</View>
        {resend && <View className="hint">重发不会延长时间。要改说明，请先撤销这次请求。</View>}
        {error && <View className="problem">{error}</View>}
        <View className="action-pair">
          <Button className="action secondary" disabled={busy} onClick={() => goBack()}>
            {checking ? '返回待办' : '取消'}
          </Button>
          <Button className="action share-help" disabled={busy || !valid} onClick={share}>
            {!busy && !checking && <ActionIcon name="share" />}
            {busy ? '正在核对…' : checking ? '核对分享结果' : resend ? helpLabels.again : helpLabels.share}
          </Button>
        </View>
      </View>
    </Sheet>
  )
}
