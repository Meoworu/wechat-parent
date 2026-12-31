import { expect, test } from 'vitest'
import { outing, cases } from '../activity-invitation/fixtures'
import type { Bus } from '../../packages/contracts/src'
test('共享家庭不重复建日程，个人和组织目标独立，退出、删除和重答逐步对账', async () => {
  const f = await outing(),
    { a, b, c, familyId, guest } = f
  const { ref, activityId } = await f.activate()
  const [person] = (await b.call('family.roster', { familyId: guest.familyId })).caregivers
  const { inviteRef } = await b.call('invite.create', {
    familyId: guest.familyId,
    expectedVersion: person.version,
    caregiverId: person.caregiverId,
    operationId: 'inv'
  })
  await c.call('invite.accept', { inviteRef, displayName: '小晴', operationId: 'accept', expectedVersion: 1 })
  await c.call('family.select', { familyId: guest.familyId, operationId: 'select' })
  const clients: Record<string, Bus> = { host: a, yu: b, qi: c }
  for (const [i, s] of cases.flows.join.entries()) {
    const bus = clients[s.actor]
    const x = await bus.call('activity.open', { ref })
    const base = {
      ref,
      operationId: 'op' + i,
      arrangementRevision: x.arrangementRevision,
      expectedResponseVersion: x.myResponse?.responseVersion ?? 0
    }
    if (s.action === 'yes' || s.action === 'no') {
      await bus.call('activity.reply', {
        ...base,
        alias: '小满',
        choice: s.action,
        adults: s.party?.[0],
        children: s.party?.[1]
      })
    } else if (s.action === 'loseMembership') {
      const m = (await b.call('family.roster', { familyId: guest.familyId })).caregivers[0]
      await b.call('member.remove', {
        familyId: guest.familyId,
        caregiverId: m.caregiverId,
        expectedVersion: m.version,
        operationId: 'remove'
      })
    } else {
      const target =
        s.target === 'personal'
          ? { targetKind: 'personal' as const }
          : { targetKind: 'family' as const, familyId: s.target === 'O' ? familyId : guest.familyId }
      const state = await bus.call('activity.status', { ref, ...target })
      const input = { ...base, ...target, expectedLinkVersion: state.linkVersion! }
      if (s.action === 'join')
        await bus.call('activity.join', {
          ...input,
          version: x.version,
          expectedTargetVersion: state.targetVersion!,
          intent: 'join'
        })
      else await bus.call('activity.unlink', input)
    }
    const summary = await a.call('activity.summary', { activityId })
    const { confirmed, adults, children, pending, declined } = summary.counts
    expect(
      [confirmed, adults, children, summary.total, pending, declined, summary.joinedFamilyCount],
      s.action + i
    ).toEqual(s.expected)
  }
  expect(f.docs().filter((d) => d.kind === 'task' && d.familyId === guest.familyId)).toHaveLength(1)
  expect((await b.call('activity.mine', { section: 'personal' })).rows).toHaveLength(1)
})
test('change 黄金序列逐步核对名单与家庭数，首次加入并发对同一份日程收敛', async () => {
  const f = await outing(),
    { a, b, c, guest } = f
  const { ref, activityId } = await f.activate()
  const zhou = f.client('zhou')
  await zhou.call('session.open', {})
  const familyId = guest.familyId
  const [person] = (await b.call('family.roster', { familyId })).caregivers
  const { inviteRef } = await b.call('invite.create', {
    familyId,
    expectedVersion: person.version,
    caregiverId: person.caregiverId,
    operationId: 'inv'
  })
  await c.call('invite.accept', { inviteRef, displayName: '小晴', operationId: 'accept', expectedVersion: 1 })
  await c.call('family.select', { familyId, operationId: 'select' })
  const clients: Record<string, Bus> = { yu: b, qi: c, zhou }
  const target = { familyId, targetKind: 'family' as const, ref }
  for (const [i, s] of cases.flows.change.entries()) {
    const bus = s.actor ? clients[s.actor] : a
    const x = await bus.call('activity.open', { ref })
    const base = {
      ref,
      operationId: 'op' + i,
      arrangementRevision: x.arrangementRevision,
      expectedResponseVersion: x.myResponse?.responseVersion ?? 0
    }
    if (s.action === 'yes' || s.action === 'no') {
      await bus.call('activity.reply', {
        ...base,
        alias: '小满',
        choice: s.action,
        adults: s.party?.[0],
        children: s.party?.[1]
      })
    } else if (s.action === 'join') {
      if (s.actor === 'yu') {
        const results = await Promise.all(
          [b, c].map((client) =>
            client.call('activity.join', {
              ...base,
              ...target,
              version: x.version,
              expectedTargetVersion: 0,
              expectedLinkVersion: 0,
              intent: 'join'
            })
          )
        )
        expect(results[0].taskId).toEqual(results[1].taskId)
      }
      expect((await bus.call('activity.status', target)).joined).toBe(true)
    } else if (s.action === 'update') {
      const state = await bus.call('activity.status', { ...target, review: true })
      await bus.call('activity.join', {
        ...base,
        ...target,
        version: x.version,
        expectedTargetVersion: state.targetVersion!,
        expectedLinkVersion: state.linkVersion!,
        reviewRef: state.reviewRef,
        intent: 'update',
        decisions: 'apply'
      })
    } else {
      const change = { activityId, expectedVersion: x.version, familyId: f.familyId }
      const cancel = s.action === 'cancel'
      const { reviewRef } = await a.call(
        'activity.changePreview',
        cancel
          ? { ...change, intent: 'cancel' }
          : { ...change, intent: 'change', publicFields: { ...x.detail, [s.action]: s.value } }
      )
      await a.call(cancel ? 'activity.cancel' : 'activity.confirmChange', {
        ...change,
        reviewRef,
        operationId: base.operationId
      })
    }
    const summary = await a.call('activity.summary', { activityId })
    if (s.expected) {
      const { confirmed, adults, children, pending, declined } = summary.counts
      expect(
        [confirmed, adults, children, summary.total, pending, declined, summary.joinedFamilyCount],
        s.action + i
      ).toEqual(s.expected)
    } else expect((await b.call('activity.open', { ref })).total).toBeNull()
  }
  expect(f.docs().filter((d) => d.kind === 'task' && d.familyId === familyId)).toHaveLength(1)
})
