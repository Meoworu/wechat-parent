import { expect, test } from 'vitest'
import { setup } from '../schedule-fixture'
import type { Schedule } from '../../../packages/contracts/src'

async function scene() {
  const f = setup(),
    { a, b, c } = f
  const { familyId } = await a.call('session.open', {})
  const { task } = await a.call('task.create', {
    familyId,
    operationId: 'new',
    localItemId: 'ride',
    title: '接孩子',
    homeSchedule: { date: '2026-12-30', time: '16:30', precision: 'minute' }
  })
  const target = { familyId, taskId: task.taskId }
  const instruction = '东侧接送区等候'
  const prepare = (operationId = 'prepare') =>
    a.call('help.prepare', { ...target, expectedVersion: task.version, instruction, operationId })
  const draft = await prepare()
  await expect(b.call('help.open', { ref: draft.previewRef })).rejects.toThrow('LINK_UNAVAILABLE')
  const activate = () =>
    a.call('help.activate', {
      operationId: 'activate',
      previewRef: draft.previewRef,
      expectedVersion: draft.version
    })
  const { ref } = await activate()
  const read = async () =>
    ((await a.call('schedule.list', { familyId })) as Schedule).groups.flatMap((g) => g.tasks)[0]
  const requestId = (await read()).handoffId!
  const reply = (bus = b) =>
    bus.call('help.respond', { ref, willing: true, operationId: 'reply', displayAlias: '橘子' })
  const review = () => a.call('help.review', { ...target, requestId })
  const confirm = async () => {
    const p = await review(),
      row = p.offers[0]
    return a.call('help.confirm', {
      familyId,
      requestId,
      expectedVersion: p.version,
      detailsVersion: p.detailsVersion,
      matchCode: row.matchCode,
      verified: true,
      responseId: row.responseId,
      responseVersion: row.version,
      operationId: 'confirm'
    })
  }
  return { ...f, ref, instruction, read, target, requestId, reply, review, confirm, prepare, activate }
}
test('公开白名单、同名响应、核实前隔离、单人确认、完成后拒绝旧卡', async () => {
  const { a, b, c, ref, read, reply, review, confirm, instruction, activate } = await scene()
  expect((await activate()).ref).toBe(ref)
  expect(JSON.stringify(await b.call('help.open', { ref }))).not.toMatch(
    /东侧|孩子|family|taskId|instruction/
  )
  const one = await reply()
  await reply(c)
  expect((await review()).offers).toHaveLength(2)
  await expect(b.call('help.detail', { ref })).rejects.toThrow()
  await confirm()
  expect((await read()).help).toMatchObject({ state: 'taken', alias: '橘子' })
  await expect(c.call('help.detail', { ref })).rejects.toThrow()
  expect(await b.call('help.detail', { ref })).toMatchObject({ instruction })
  await b.call('help.complete', { ref, operationId: 'done', expectedVersion: 1 })
  expect((await read()).done).toBe(true)
  await expect(b.call('help.detail', { ref })).rejects.toThrow()
  expect((await b.call('help.status', { ref, operationId: 'done' })).recorded).toBe(true)
})
test.each(['revoke', 'quit', 'change', 'expire'])(
  '确认后 %s 外部授权即时失效，无定时器也拒绝',
  async (action) => {
    const f = await scene()
    const { a, b, ref, read, target, requestId } = f
    await f.reply()
    await f.confirm()
    const t = await read()
    if (action === 'revoke')
      await a.call('help.revoke', {
        familyId: target.familyId,
        requestId,
        operationId: 'r',
        expectedVersion: t.help!.version
      })
    if (action === 'quit')
      await b.call('help.quit', { ref, operationId: 'q', expectedVersion: t.help!.version })
    if (action === 'change')
      await a.call('task.edit', {
        ...target,
        operationId: 'edit',
        expectedVersion: t.version,
        homeSchedule: { precision: 'minute', date: '2026-12-30', time: '15:30' }
      })
    if (action === 'expire') f.advance(2 * 86400000)
    await expect(b.call('help.detail', { ref })).rejects.toThrow()
    await expect(b.call('help.complete', { ref, operationId: 'late', expectedVersion: 1 })).rejects.toThrow()
    expect((await read()).assignmentState).toBe('replan')
    expect(JSON.stringify(f.docs())).not.toContain(f.instruction)
  }
)
test('撤回、重新回应、拒绝、旧核对号和冒用请求', async () => {
  const f = await scene(),
    { b, c, ref, requestId, target } = f
  const r = await f.reply()
  await b.call('help.withdraw', {
    ref,
    operationId: 'w',
    expectedVersion: r.mine!.version,
    responseId: r.mine!.responseId
  })
  expect((await f.review()).offers).toHaveLength(0)
  await b.call('help.respond', { ref, operationId: 'newOffer', willing: true, displayAlias: '小林' })
  const p = await f.review()
  expect(p.offers[0].matchCode).not.toBe(r.mine!.matchCode)
  const x = {
    familyId: target.familyId,
    requestId,
    responseId: p.offers[0].responseId,
    expectedVersion: p.version,
    detailsVersion: p.detailsVersion,
    responseVersion: p.offers[0].version,
    operationId: 'reject'
  }
  await expect(c.call('help.reject', x)).rejects.toThrow()
  await f.a.call('help.reject', x)
  expect((await f.review()).offers).toHaveLength(0)
})

test('外部响应后入家，旧编号失效，重新回应后仅可查看原任务', async () => {
  const { a, b, reply, review, target, requestId, ref, confirm } = await scene()
  const { familyId, taskId } = target
  const first = await reply()
  const p = await review()
  await b.call('session.open', {})
  const [person] = (await a.call('family.roster', { familyId })).caregivers
  const { inviteRef } = await a.call('invite.create', {
    familyId,
    operationId: 'invite',
    expectedVersion: person.version,
    caregiverId: person.caregiverId
  })
  await b.call('invite.accept', { inviteRef, operationId: 'accept', displayName: '小满', expectedVersion: 1 })
  const old = p.offers[0]
  await expect(
    a.call('help.confirm', {
      familyId,
      requestId,
      operationId: 'old',
      detailsVersion: p.detailsVersion,
      expectedVersion: p.version,
      responseId: old.responseId,
      responseVersion: old.version,
      verified: true,
      matchCode: old.matchCode
    })
  ).rejects.toThrow('REQUEST_CHANGED')
  const second = await b.call('help.respond', {
    ref,
    operationId: 'replyAgain',
    displayAlias: '新称呼',
    willing: true
  })
  expect(second.mine!.matchCode).not.toBe(first.mine!.matchCode)
  await confirm()
  expect(await b.call('help.detail', { ref })).toEqual({ status: 'member', familyId, taskId })
  const joined = (await a.call('family.roster', { familyId })).caregivers[0]
  await a.call('member.remove', {
    familyId,
    caregiverId: joined.caregiverId,
    expectedVersion: joined.version,
    operationId: 'delete'
  })
  await expect(b.call('help.detail', { ref })).rejects.toThrow()
})
test('后台到期清扫可重入，关停时拒绝新增，旧授权仍可收回', async () => {
  const { sweepHandoffs } = await import('../../../cloudfunctions/maintenance/handoff')
  const f = await scene()
  await f.reply()
  await f.confirm()
  f.advance(2 * 86400000)
  f.rollback()
  await expect(sweepHandoffs(f.db, f.now())).rejects.toThrow()
  await sweepHandoffs(f.db, f.now())
  await sweepHandoffs(f.db, f.now())
  expect(JSON.stringify(f.docs())).not.toContain(f.instruction)
  expect((await f.read()).assignmentState).toBe('replan')
})
test('关闭新增帮忙时仍可核对丢响应并撤回', async () => {
  const f = await scene(),
    old = process.env.ORANGE_HELP
  try {
    process.env.ORANGE_HELP = 'off'
    await expect(f.prepare('other')).rejects.toThrow('UNAVAILABLE')
    f.loseReply()
    await expect(f.reply()).rejects.toThrow('CHECK_STATUS')
    expect(await f.b.call('help.status', { ref: f.ref, operationId: 'reply' })).toMatchObject({
      recorded: true,
      state: 'offered'
    })
    await f.a.call('help.revoke', {
      familyId: f.target.familyId,
      requestId: f.requestId,
      expectedVersion: 1,
      operationId: 'revoke'
    })
    await expect(f.b.call('help.open', { ref: f.ref })).rejects.toThrow()
  } finally {
    if (old === undefined) delete process.env.ORANGE_HELP
    else process.env.ORANGE_HELP = old
  }
})
test('只允许确认后专属引用生成分享路径，菜单永远回首页', async () => {
  const { helpShare } = await import('../../../apps/miniprogram/src/services/help-share')
  expect(helpShare('menu', 'a'.repeat(48))).toBe('/pages/home/index')
  expect(helpShare('button', '')).toBe('/pages/home/index')
  expect(helpShare('button', 'a'.repeat(48))).toBe('/pages/help/index?ref=' + 'a'.repeat(48))
})
