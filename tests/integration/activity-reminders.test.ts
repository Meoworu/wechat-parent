import { test, expect } from 'vitest'
import { outing } from '../activity-invitation/fixtures'
import { scan } from '../../cloudfunctions/maintenance/reminders'
import type { Input } from '../../packages/contracts/src'

async function linked() {
  const f = await outing(),
    { a, b, guest } = f
  const { ref, activityId } = await f.activate()
  const base = { ref, arrangementRevision: 1, expectedResponseVersion: 1 }
  await b.call('activity.reply', {
    ...base,
    expectedResponseVersion: 0,
    choice: 'yes',
    alias: '小雨',
    adults: 1,
    children: 0,
    operationId: 'response'
  })
  const { familyId } = guest
  const target = { targetKind: 'family' as const, familyId }
  const join = {
    ...base,
    expectedLinkVersion: 0,
    expectedTargetVersion: 0,
    version: 1,
    intent: 'join' as const
  }
  const { taskId } = await b.call('activity.join', { ...join, ...target, operationId: 'family' })
  const { personalId } = await b.call('activity.join', {
    ...join,
    targetKind: 'personal',
    operationId: 'personal'
  })
  const { caregiverId } = (await b.call('family.roster', { familyId })).caregivers[0]
  await b.call('caregiver.bindSelf', { familyId, caregiverId, expectedVersion: 1, operationId: 'self' })
  const task = { familyId, taskId: taskId! },
    person = { personalId: personalId! }
  await b.call('assignment.choose', {
    ...task,
    caregiverId,
    intent: 'once',
    expectedVersion: 1,
    operationId: 'responsible'
  })
  async function change(patch: { time?: string; description?: string; place?: string }) {
    const { detail, version: expectedVersion } = await a.call('activity.open', { ref })
    const input = { activityId, expectedVersion, familyId: f.familyId }
    const { reviewRef } = await a.call('activity.changePreview', {
      ...input,
      intent: 'change',
      publicFields: { ...detail, ...patch }
    })
    return a.call('activity.confirmChange', { ...input, operationId: 'change' + expectedVersion, reviewRef })
  }
  const enable = async (t: Input<'reminder.options'>, operationId: string) => {
    const v = await b.call('reminder.options', t)
    return b.call('reminder.enable', {
      ...t,
      operationId,
      expectedVersion: v.version,
      generation: v.generation,
      fireAt: f.now() + 1000,
      authorization: 'accepted',
      templateKey: 'once'
    })
  }
  return { ...f, change, task, person, enable, base, target }
}
test('个人与家庭两条独立授权，不能代订、混读、借退出重加复活', async () => {
  const f = await linked(),
    { enable, task, person, b, c, base, change } = f
  await expect(c.call('reminder.options', person)).rejects.toThrow('FORBIDDEN')
  await expect(b.call('reminder.options', { ...task, ...person })).rejects.toThrow('INVALID_INPUT')
  expect((await enable(task, 'fam')).state).toBe('scheduled')
  expect((await enable(person, 'mine')).state).toBe('scheduled')
  await change({ description: '多带水' })
  expect((await b.call('reminder.options', person)).state).toBe('scheduled')
  expect((await b.call('reminder.options', task)).state).toBe('scheduled')
  await b.call('activity.unlink', {
    ...base,
    operationId: 'bye',
    expectedLinkVersion: 1,
    targetKind: 'personal'
  })
  await expect(b.call('reminder.options', person)).rejects.toThrow()
  let sends = 0
  f.advance(1000)
  await scan(
    f.db,
    async () => {
      sends++
      return 'accepted'
    },
    f.now
  )
  expect(sends).toBe(1)
})
test('地点改动使已安排提醒、旧任务写入失效；报名不默改日程，核对版本防手改覆盖', async () => {
  const f = await linked(),
    { b, task, person, change, base, target, enable } = f
  await enable(task, 'fam')
  await enable(person, 'mine')
  const { scope, viewRevision } = await b.call('schedule.list', { familyId: task.familyId })
  await change({ place: '北门' })
  const list = await b.call('schedule.list', {
    familyId: task.familyId,
    knownScope: scope,
    knownRevision: viewRevision
  })
  expect('groups' in list && list.groups[0].tasks[0].activity?.state).toBe('outdated')
  await expect(
    b.call('task.setDone', { ...task, operationId: 'done', expectedVersion: 0, done: true })
  ).rejects.toThrow()
  await b.call('activity.reply', {
    ...base,
    choice: 'yes',
    adults: 1,
    children: 0,
    alias: '小雨',
    arrangementRevision: 2,
    operationId: 'again'
  })
  const review = await b.call('activity.status', { ref: base.ref, ...target, review: true })
  expect(review.outdated).toBe(true)
  const x = {
    ...base,
    ...target,
    arrangementRevision: 2,
    version: 2,
    expectedResponseVersion: 2,
    expectedTargetVersion: 1,
    expectedLinkVersion: 1,
    reviewRef: review.reviewRef,
    intent: 'update' as const,
    decisions: 'apply' as const,
    operationId: 'update'
  }
  await b.call('activity.join', x)
  expect((await b.call('activity.status', { ref: base.ref, ...target })).adopted?.place).toBe('北门')
  expect((await b.call('reminder.options', task)).state).not.toBe('scheduled')
  f.advance(1000)
  let sends = 0
  await scan(
    f.db,
    async () => {
      sends++
      return 'accepted'
    },
    f.now
  )
  expect(sends).toBe(0)
})
test('最后解除不再参加，旧条目保留，重复报名不恢复', async () => {
  const { b, base, target, task } = await linked()
  await b.call('activity.reply', { ...base, operationId: 'no', choice: 'no', alias: '小雨' })
  const list = await b.call('schedule.list', { familyId: task.familyId })
  expect('groups' in list && list.groups[0].tasks[0].activity?.state).toBe('left')
  await expect(b.call('reminder.options', task)).rejects.toThrow()
})
test('目标回执必须对应原操作，拒绝不留集合记录，退出清理保留代次', async () => {
  const { b, base, target, db, docs, now } = await linked()
  const status = (originalOperationId: string) =>
    b.call('activity.status', { ref: base.ref, ...target, originalOperationId })
  expect((await status('family')).recorded).toBe(true)
  expect((await status('personal')).recorded).toBeFalsy()
  const before = await b.call('activity.open', { ref: base.ref })
  expect(Object.keys(before.myResponse!.confirmed!).sort()).toEqual(['date', 'place', 'time'])
  const r = await b.call('activity.reply', { ...base, operationId: 'no', choice: 'no', alias: '小雨' })
  expect(r.myResponse?.confirmed).toBeUndefined()
  const { sweepActivities } = await import('../../cloudfunctions/maintenance/retire')
  await sweepActivities(db, now() + 86400001)
  expect(docs().filter((d) => d.kind === 'activityLink' && d.active)).toHaveLength(0)
  expect((await status('family')).linkVersion).toBe(1)
})
test('抢占后修改分工或已完成不再发送，解除再加使用新代次', async () => {
  for (const mode of ['done', 'assign', 'rejoin']) {
    const f = await linked(),
      { task, b, base, target } = f
    await f.enable(task, 'sub')
    f.advance(1000)
    const change = async () => {
      if (mode === 'done')
        await b.call('task.setDone', { ...task, operationId: 'done', expectedVersion: 0, done: true })
      if (mode === 'assign') {
        const second = (await b.call('family.roster', { familyId: task.familyId })).caregivers[1]
        const list = await b.call('schedule.list', { familyId: task.familyId })
        if (!('groups' in list)) throw Error()
        const t = list.groups.flatMap((g) => g.tasks).find((t) => t.taskId === task.taskId)!
        await b.call('assignment.choose', {
          ...task,
          operationId: 'sw',
          intent: 'once',
          caregiverId: second.caregiverId,
          expectedVersion: t.version
        })
      }
      if (mode === 'rejoin') {
        await b.call('activity.unlink', { ...base, ...target, operationId: 'bye', expectedLinkVersion: 1 })
        await b.call('activity.join', {
          ...base,
          ...target,
          version: 1,
          operationId: 'again',
          expectedTargetVersion: 1,
          expectedLinkVersion: 2,
          intent: 'join'
        })
      }
    }
    let sends = 0
    let claimed = false
    const db: typeof f.db = {
      ...f.db,
      async run(work) {
        const value = await f.db.run(work)
        if (!claimed && f.docs().some((r) => r.kind === 'reminder' && r.state === 'sending')) {
          claimed = true
          await change()
        }
        return value
      }
    }
    await scan(
      db,
      async () => {
        sends++
        return 'accepted'
      },
      f.now
    )
    expect(claimed).toBe(true)
    expect(sends, mode).toBe(0)
  }
})
test('家庭锁等待期间刚被撤销的订阅不能被旧快照重新抢占', async () => {
  const f = await linked()
  await f.enable(f.task, 'once')
  f.advance(1000)
  let sends = 0
  const db: typeof f.db = {
    ...f.db,
    run(work) {
      return f.db.run((tx) =>
        work({
          ...tx,
          async lockHome() {
            const job = f.docs().find((r) => r.kind === 'reminder')!
            if (job.state === 'scheduled')
              await tx.put(job.reminderId, { ...job, state: 'cancelled', version: job.version + 1 })
          }
        })
      )
    }
  }
  await scan(
    db,
    async () => {
      sends++
      return 'accepted'
    },
    f.now
  )
  expect(sends).toBe(0)
  expect(f.docs().find((r) => r.kind === 'reminder').state).toBe('cancelled')
})
test('个人与家庭分别核验日历，取消系统弹窗不触发微信授权，改期拒绝旧请求和帮忙', async () => {
  const f = await linked(),
    { task, b, c, person, change, base } = f
  const { CalendarWriter } = await import('../../apps/miniprogram/src/services/calendar')
  const list = await b.call('schedule.list', { familyId: task.familyId })
  if (!('groups' in list)) throw Error()
  const family = list.groups.flatMap((g) => g.tasks).find((t) => t.taskId === task.taskId)!
  const detail = (await b.call('activity.open', { ref: base.ref })).detail
  const personal = {
    ...person,
    version: 1,
    done: false,
    title: detail.title,
    sourceFacts: { date: detail.date, time: detail.time, kind: 'meeting' as const }
  }
  let writes = 0
  const add = (t: typeof family | typeof personal) =>
    new CalendarWriter().add(b, t, t.title, 15, 'once', async () => {
      writes++
      return 'cancel'
    })
  for (const t of [personal, family]) expect(await add(t)).toBe('cancel')
  for (const x of [task, person]) expect((await b.call('reminder.options', x)).state).toBe('off')
  const p = await b.call('help.prepare', {
    ...task,
    expectedVersion: family.version,
    instruction: '请在北门等',
    operationId: 'hp'
  })
  const { ref } = await b.call('help.activate', {
    previewRef: p.previewRef,
    expectedVersion: p.version,
    operationId: 'ha'
  })
  await c.call('help.respond', { ref, operationId: 'offer', willing: true, displayAlias: '小橘' })
  await change({ time: '10:00' })
  for (const t of [personal, family]) await expect(add(t)).rejects.toThrow()
  expect(writes).toBe(2)
  await expect(
    c.call('help.respond', { ref, operationId: 'again', willing: true, displayAlias: '小橘' })
  ).rejects.toThrow()
  const refreshed = await b.call('schedule.list', {
    familyId: task.familyId,
    knownRevision: list.viewRevision,
    knownScope: list.scope
  })
  expect('groups' in refreshed && refreshed.groups[0].tasks[0].activity?.state).toBe('outdated')
})
