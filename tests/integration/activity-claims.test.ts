import { expect, test } from 'vitest'
import { fixture } from '../activity-invitation/fixtures'
test('同版激活收敛为一个引用，领取先告知，完成时才计数，重复无重名泄漏', async () => {
  const { a, b, c, familyId, guest, visitor, preview, docs } = await fixture()
  const [p, q] = await Promise.all([preview(), preview('2')])
  const result = await Promise.all([p, q].map((x) => a.call('class.activate', x)))
  expect(result[0]).toEqual(result[1])
  const { classRef, publicationId } = result[0]
  expect(publicationId).toBeTruthy()
  const read = () => a.call('class.claims', { familyId, publicationId: publicationId! })
  for (const [bus, session] of [
    [b, guest],
    [c, visitor]
  ] as const) {
    const x = { familyId: session.familyId, classRef }
    const n = (await read()).total
    expect(await bus.call('class.claimInfo', x)).toMatchObject({ state: 'new', disclosureVersion: 1 })
    await expect(bus.call('checklist.claim', { ...x, operationId: 'old' })).rejects.toThrow('REVIEW_REQUIRED')
    const y = { ...x, operationId: 'claim', disclosureVersion: 1 as const, alias: ' 小雨 ' }
    expect((await bus.call('checklist.claim', y)).state).toBe('creating')
    expect((await read()).total).toBe(n)
    expect((await bus.call('checklist.claim', y)).state).toBe('ready')
    expect(
      (await bus.call('checklist.claim', { ...y, operationId: 'again', alias: '别人' })).alreadyClaimed
    ).toBe(true)
    expect(await bus.call('class.claimInfo', x)).toMatchObject({ state: 'current' })
    await expect(
      bus.call('class.claims', { familyId: session.familyId, publicationId: publicationId! })
    ).rejects.toThrow('FORBIDDEN')
  }
  expect((await read()).rows).toEqual([1, 2].map((ordinal) => ({ ordinal, alias: '小雨', state: 'claimed' })))
  expect((await a.call('class.publications', { familyId })).rows[0]).toMatchObject({
    claimCount: 2,
    sourceTotal: 2,
    classRef
  })
  expect(docs().filter((r) => r.kind === 'firstClaim')).toHaveLength(2)
  expect(JSON.stringify(await b.call('class.open', { classRef }))).not.toMatch(/妈妈|小雨|familyId|sourceId/)
})
test('旧卡领取不补录，跨版不混入，空称呼只给序号，丢响应核对', async () => {
  const f = await fixture()
  const { a, b, c, guest, visitor, source, familyId } = f
  const old = await f.publish('old', true)
  const x = { familyId: guest.familyId, classRef: old.classRef, operationId: 'old' }
  await b.call('checklist.claim', x)
  await b.call('checklist.claim', x)
  await a.call('source.save', { ...source, familyId, operationId: 'edit', title: '春游更新' })
  const { classRef, publicationId } = await f.publish('new', false, 2)
  const info = { familyId: guest.familyId, classRef }
  expect((await b.call('class.claimInfo', info)).state).toBe('newer')
  await b.call('checklist.claim', { ...info, operationId: 'again', disclosureVersion: 1 })
  const v = { ...info, familyId: visitor.familyId, operationId: 'new', disclosureVersion: 1 as const }
  await c.call('checklist.claim', v)
  await c.call('checklist.claim', v)
  expect((await a.call('class.claims', { familyId, publicationId: publicationId! })).rows).toEqual([
    { ordinal: 1, state: 'claimed' }
  ])
})

test('跨版创建中换人必须先失效，旧告知不被重放，发布者不能读取家庭副本', async () => {
  const f = await fixture(),
    { a, b, c, guest, source, familyId } = f
  const { familyId: home } = guest
  const [person] = (await b.call('family.roster', { familyId: home })).caregivers
  const { inviteRef } = await b.call('invite.create', {
    familyId: home,
    expectedVersion: person.version,
    caregiverId: person.caregiverId,
    operationId: 'inv'
  })
  await c.call('invite.accept', { inviteRef, displayName: '接力', operationId: 'accept', expectedVersion: 1 })
  await c.call('family.select', { familyId: home, operationId: 'select' })
  const old = await f.publish()
  await a.call('source.save', { ...source, familyId, operationId: 'v2', title: '更正春游' })
  const latest = await f.publish('new', false, 2)
  const x = {
    familyId: home,
    classRef: old.classRef,
    disclosureVersion: 1 as const,
    alias: '原来',
    operationId: 'first'
  }
  const y = { ...x, alias: '接手', operationId: 'second' }
  const [one, two] = await Promise.all([
    c.call('checklist.claim', x),
    b.call('checklist.claim', { ...y, classRef: latest.classRef, operationId: 'v2' })
  ])
  expect(one.copyId).toBe(two.copyId)
  await expect(b.call('checklist.claim', y)).rejects.toThrow('REVIEW_REQUIRED')
  const m = (await b.call('family.roster', { familyId: home })).caregivers[0]
  await b.call('member.remove', {
    familyId: home,
    caregiverId: m.caregiverId,
    operationId: 'remove',
    expectedVersion: m.version
  })
  await expect(c.call('checklist.claim', x)).rejects.toThrow()
  expect((await b.call('checklist.claim', y)).state).toBe('ready')
  await expect(a.call('preparation.preview', { familyId, copyId: one.copyId })).rejects.toThrow()
  expect((await a.call('class.claims', { familyId, publicationId: old.publicationId! })).rows[0].alias).toBe(
    '接手'
  )
  expect((await a.call('class.claims', { familyId, publicationId: latest.publicationId! })).total).toBe(0)
})
