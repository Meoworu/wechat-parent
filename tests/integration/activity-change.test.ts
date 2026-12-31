import { test, expect } from 'vitest'
import { outing, cases } from '../activity-invitation/fixtures'
test('改说明保留人数，改期改址待重确认，旧卡展示取消，截止不可重开', async () => {
  const f = await outing(),
    { a, b, familyId } = f,
    { ref, activityId } = await f.activate()
  const open = () => b.call('activity.open', { ref })
  const reply = async (operationId: string) => {
    const x = await open()
    return b.call('activity.reply', {
      ref,
      operationId,
      alias: '小林',
      choice: 'yes',
      adults: 2,
      children: 1,
      arrangementRevision: x.arrangementRevision,
      expectedResponseVersion: x.myResponse?.responseVersion ?? 0
    })
  }
  const change = async (patch?: Partial<typeof cases.activity>) => {
    const { version: expectedVersion, detail } = await open()
    const base = { activityId, familyId, expectedVersion }
    const { reviewRef } = await a.call(
      'activity.changePreview',
      patch
        ? { ...base, intent: 'change', publicFields: { ...detail, ...patch } }
        : { ...base, intent: 'cancel' }
    )
    return a.call(patch ? 'activity.confirmChange' : 'activity.cancel', {
      ...base,
      reviewRef,
      operationId: 'change' + expectedVersion
    })
  }
  await reply('first')
  await change({ description: '穿运动鞋' })
  expect((await open()).total).toBe(3)
  await change({ time: '10:00' })
  expect((await open()).myResponse?.pending).toBe(true)
  expect((await open()).total).toBe(0)
  await change({ time: '09:00' })
  expect((await open()).total).toBe(0)
  await reply('again')
  await change({ place: '北门' })
  expect((await a.call('activity.summary', { activityId })).counts.pending).toBe(1)
  await change()
  expect(await open()).toMatchObject({ status: 'cancelled', total: null })
  await expect(reply('late')).rejects.toThrow('REQUEST_CHANGED')
})
