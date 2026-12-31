import { test, expect } from 'vitest'
import { outing, cases } from '../activity-invitation/fixtures'
test('同名、跨群、改答、拒绝逐项复算，非发起人不能查名单', async () => {
  const f = await outing(),
    { ref, activityId } = await f.activate()
  for (const [index, step] of cases.flows.reply.entries()) {
    const b = f.client(step.actor)
    const open = await b.call('activity.open', { ref })
    if (step.action !== 'view') {
      const x = {
        ref,
        operationId: 'reply' + index,
        arrangementRevision: open.arrangementRevision,
        expectedResponseVersion: open.myResponse?.responseVersion ?? 0,
        alias: '小雨',
        choice: step.action === 'yes' ? ('yes' as const) : ('no' as const),
        adults: step.party?.[0],
        children: step.party?.[1]
      }
      const result = await b.call('activity.reply', x)
      expect(await b.call('activity.reply', x)).toEqual(result)
      await expect(b.call('activity.reply', { ...x, operationId: 'changed' + index })).rejects.toThrow(
        'STALE_VERSION'
      )
      await expect(b.call('activity.reply', { ...x, adults: -1 })).rejects.toThrow('INVALID_INPUT')
    }
    const s = await f.a.call('activity.summary', { activityId })
    const { confirmed, adults, children, pending, declined } = s.counts
    expect([confirmed, adults, children, s.total, pending, declined, s.joinedFamilyCount]).toEqual(
      step.expected
    )
    await expect(b.call('activity.summary', { activityId })).rejects.toThrow('FORBIDDEN')
  }
})
