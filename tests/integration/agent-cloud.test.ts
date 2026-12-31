import { expect, test } from 'vitest'
import { setup } from './schedule-fixture'
import { service, identity } from '../../cloudfunctions/family/core/cloudbase'

export async function home() {
  const fixture = setup(),
    { a } = fixture
  const { familyId } = await a.call('session.open', {})
  const roster = await a.call('child.save', {
    familyId,
    operationId: 'child',
    expectedVersion: 0,
    nickname: '果果'
  })
  const childId = roster.children[0].childId,
    caregiverId = roster.caregivers[0].caregiverId
  const memory = () => a.call('memory.explain', { familyId })
  const update = async (operationId: string) => ({
    familyId,
    operationId,
    expectedVersion: (await memory()).revision
  })
  const scope = { childId, taskKind: 'clothing', dayKind: 'weekday', timeBand: 'morning' } as const
  const draft = {
    title: '穿校服',
    childId,
    homeSchedule: { date: '2026-12-30', precision: 'minute', time: '07:00' }
  } as const
  const create = (id: string) => ({ familyId, ...draft, operationId: id, localItemId: id })
  return { ...fixture, scope, draft, create, update, memory, familyId, childId, caregiverId }
}
test('云命令只学首次手选，跨家、过期代次、清除重放与同名重建', async () => {
  const { a, b, db, now, familyId, create, memory, update, scope, caregiverId, draft } = await home()
  await b.call('session.open', {})
  await expect(b.call('memory.explain', { familyId })).rejects.toThrow('FORBIDDEN')
  const stale = service(db, identity({ APPID: 'wx48d26c4c06bdfdbe', OPENID: 'a' }), now, undefined, {
    ...(await a.call('session.open', {})),
    membershipGeneration: 2
  })
  await expect(stale.call('assignment.preview', { familyId, draft })).rejects.toThrow('FORBIDDEN')
  const input = { ...create('one'), caregiverId }
  await a.call('task.create', input)
  await a.call('task.create', input)
  expect((await memory()).records).toHaveLength(1)
  expect(await a.call('assignment.preview', { familyId, draft })).toMatchObject({
    reason: 'LAST_SELECTED',
    scope
  })
  const policy = { ...(await update('set')), mode: 'fixed' as const, scope, caregiverId }
  await a.call('policy.set', policy)
  await a.call('memory.forget', { ...(await update('forget')), scope })
  await a.call('policy.set', policy)
  await a.call('task.create', input)
  expect(await memory()).toMatchObject({ records: [], policies: [] })
  await a.call('policy.set', { ...policy, ...(await update('new')) })
  await a.call('caregiver.remove', { familyId, caregiverId, expectedVersion: 1, operationId: 'remove' })
  await a.call('caregiver.save', { familyId, label: '爸爸', expectedVersion: 0, operationId: 'replace' })
  expect((await memory()).policies).toEqual([])
})
test('云端授权、本人时段、自动来源不自学、接送只预填、批内冲突', async () => {
  const { a, familyId, create, memory, update, scope, caregiverId } = await home()
  await a.call('policy.set', { ...(await update('fixed')), mode: 'fixed', scope, caregiverId })
  expect((await a.call('task.create', create('off'))).task.responsibleCaregiverId).toBeUndefined()
  await a.call('settings.update', { ...(await update('enable')), autoEnabled: true })
  const auto = await a.call('task.create', create('auto'))
  expect(auto.task.responsibleCaregiverId).toBe(caregiverId)
  expect((await memory()).records).toEqual([])
  await a.call('assignment.undo', {
    familyId,
    operationId: 'undo',
    taskId: auto.task.taskId,
    expectedVersion: 1
  })
  expect((await a.call('task.create', create('auto'))).task.responsibleCaregiverId).toBeUndefined()
  const startAt = Date.parse('2026-12-30T06:00:00+08:00'),
    endAt = startAt + 7200000
  await expect(a.call('availability.set', { ...(await update('bad')), startAt, endAt })).rejects.toThrow(
    'FORBIDDEN'
  )
  await a.call('caregiver.bindSelf', { familyId, caregiverId, operationId: 'bind', expectedVersion: 1 })
  await a.call('availability.set', { ...(await update('busy')), startAt, endAt })
  expect((await a.call('task.create', create('busyTask'))).task.responsibleCaregiverId).toBeUndefined()
  await a.call('availability.set', { ...(await update('free')), startAt, endAt, remove: true })
  await a.call('policy.set', {
    ...(await update('ride')),
    mode: 'fixed',
    scope: { ...scope, taskKind: 'pickup' },
    caregiverId
  })
  const s = await a.call('source.save', {
    familyId,
    operationId: 'save',
    revision: 0,
    title: '接回',
    reviewedItems: ['a', 'b'].map((itemId) => ({
      itemId,
      scope: 'home',
      kind: 'item',
      title: '接孩子',
      date: '2026-12-30',
      time: '07:00'
    }))
  })
  await a.call('checklist.claim', {
    familyId,
    operationId: 'claim',
    sourceId: s.sourceId,
    expectedVersion: 1
  })
  const list = await a.call('schedule.list', { familyId })
  const rides = 'groups' in list ? list.groups.flatMap((g) => g.tasks).filter((t) => t.copyId) : []
  expect(rides.map((t) => t.plannedCaregiverId)).toEqual([caregiverId, undefined])
  expect(rides[0].responsibleCaregiverId).toBeUndefined()
  await expect(
    a.call('assignment.confirm', {
      familyId,
      taskId: rides[0].taskId,
      caregiverId,
      offline: true,
      expectedVersion: 1,
      operationId: 'fake'
    })
  ).rejects.toThrow('FORBIDDEN')
})
import { sweepAgent } from '../../cloudfunctions/maintenance/agent'
test('暂停不补录、本人纠错、清理代次隔离、30 天到期', async () => {
  const { a, db, now, advance, memory, update, create, caregiverId, scope } = await home()
  const add = async (id: string) => (await a.call('task.create', { ...create(id), caregiverId })).task
  await a.call('settings.update', { ...(await update('pause')), learningPaused: true })
  await add('past')
  await a.call('settings.update', { ...(await update('resume')), learningPaused: false })
  const t = await add('wrong')
  await a.call('memory.correct', { ...(await update('correct')), taskId: t.taskId })
  expect((await memory()).records).toHaveLength(0)
  await add('old')
  await a.call('memory.forget', { ...(await update('forget')), scope })
  const fresh = await add('new')
  await sweepAgent(db, now())
  expect((await memory()).records.map((r) => r.taskId)).toEqual([fresh.taskId])
  expect(await db.query({ kind: 'agent' })).toHaveLength(1)
  advance(30 * 86400000)
  expect((await memory()).records).toHaveLength(0)
  await sweepAgent(db, now())
  expect(await db.query({ kind: 'agent' })).toHaveLength(0)
})
test('候选查询失败保留手动新增和打卡', async () => {
  const { a, db, familyId, create, caregiverId } = await home()
  db.query = async () => {
    throw Error()
  }
  const { task } = await a.call('task.create', { ...create('manual'), caregiverId })
  expect(task.responsibleCaregiverId).toBe(caregiverId)
  await a.call('task.setDone', {
    familyId,
    taskId: task.taskId,
    operationId: 'done',
    expectedVersion: 0,
    done: true
  })
})
test('成员只能维护本人时段和纠正本人证据，移除后不能重放', async () => {
  const { a, b, familyId, caregiverId, create, memory, update } = await home()
  await b.call('session.open', {})
  const invite = await a.call('invite.create', {
    familyId,
    caregiverId,
    operationId: 'invite',
    expectedVersion: 1
  })
  await b.call('invite.accept', {
    inviteRef: invite.inviteRef,
    displayName: '松松',
    expectedVersion: 1,
    operationId: 'accept'
  })
  await b.call('family.select', { familyId, operationId: 'select' })
  const x = {
    ...(await update('absence')),
    startAt: Date.parse('2026-12-30T06:00:00+08:00'),
    endAt: Date.parse('2026-12-30T08:00:00+08:00')
  }
  await b.call('availability.set', x)
  expect((await memory()).unavailable).toHaveLength(0)
  expect((await b.call('memory.explain', { familyId })).unavailable).toHaveLength(1)
  await expect(b.call('settings.update', { ...(await update('unauth')), autoEnabled: true })).rejects.toThrow(
    'FORBIDDEN'
  )
  const { task } = await a.call('task.create', { ...create('member-task'), caregiverId })
  await b.call('memory.correct', { ...(await update('self')), taskId: task.taskId })
  await a.call('member.remove', { familyId, caregiverId, operationId: 'remove', expectedVersion: 2 })
  await expect(b.call('availability.set', x)).rejects.toThrow('FORBIDDEN')
})
test('遗忘前的分工页不能重放，打卡仍可用', async () => {
  const { a, familyId, caregiverId, create, update } = await home()
  const { task } = await a.call('task.create', create('prior'))
  await a.call('memory.forget', await update('wipe'))
  const ref = { familyId, taskId: task.taskId }
  await expect(
    a.call('assignment.choose', {
      ...ref,
      caregiverId,
      intent: 'firstChoice',
      expectedVersion: 1,
      operationId: 'late'
    })
  ).rejects.toThrow('STALE_VERSION')
  expect(
    (await a.call('task.setDone', { ...ref, operationId: 'done', done: true, expectedVersion: 0 })).task.done
  ).toBe(true)
})
test('过期清理失败后仍能重试，不删新代次', async () => {
  const { a, db, now, advance, update, create, caregiverId } = await home()
  await a.call('task.create', { ...create('before'), caregiverId })
  await a.call('memory.forget', await update('clear'))
  const query = db.query
  db.query = (filter, before) => {
    if (filter.familyId) throw Error()
    return query(filter, before)
  }
  await sweepAgent(db, now())
  db.query = query
  expect(await db.query({ kind: 'agentCleanup' })).toMatchObject([{ attempts: 1 }])
  await a.call('task.create', { ...create('after'), caregiverId })
  advance(61000)
  await sweepAgent(db, now())
  expect(await db.query({ kind: 'agentCleanup' })).toHaveLength(0)
  expect(await db.query({ kind: 'agent' })).toHaveLength(1)
})
test('停用自动分工、停用补漏，保留手动流程', async () => {
  const { a, familyId, create, scope, caregiverId, update } = await home()
  await a.call('policy.set', { ...(await update('rule')), scope, caregiverId, mode: 'fixed' })
  await a.call('settings.update', { ...(await update('on')), autoEnabled: true })
  process.env.ORANGE_AUTO = 'off'
  process.env.ORANGE_PREPARATION = 'off'
  try {
    expect((await a.call('task.create', create('off'))).task.responsibleCaregiverId).toBeUndefined()
    await expect(
      a.call('preparation.preview', {
        familyId,
        notice: { title: '春游', items: [{ kind: 'item', title: '带水壶' }] }
      })
    ).rejects.toThrow('MANUAL_AVAILABLE')
    expect(
      (await a.call('task.create', { ...create('choose'), caregiverId })).task.responsibleCaregiverId
    ).toBe(caregiverId)
  } finally {
    delete process.env.ORANGE_AUTO
    delete process.env.ORANGE_PREPARATION
  }
})
