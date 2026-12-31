import { expect, test } from 'vitest'
import { fixture } from '../activity-invitation/fixtures'
test('拒绝冒名、跨用途预览和越权名单', async () => {
  const f = await fixture()
  const p = await f.preview()
  await expect(f.b.call('class.activate', p)).rejects.toThrow('FORBIDDEN')
  await expect(f.b.call('class.open', { classRef: p.previewRef })).rejects.toThrow('LINK_UNAVAILABLE')
  await expect(
    f.b.call('class.publications', { familyId: f.guest.familyId, actorId: f.author.actorId } as never)
  ).rejects.toThrow('INVALID_INPUT')
  const { classRef } = await f.a.call('class.activate', p)
  await expect(f.b.call('class.claimInfo', { familyId: f.familyId, classRef })).rejects.toThrow('FORBIDDEN')
  await expect(f.b.call('activity.open', { ref: classRef })).rejects.toThrow('LINK_UNAVAILABLE')
})
test('可信持卡人读取白名单，无需补家庭资料，不创建账号、报名或浏览记录', async () => {
  const f = await fixture()
  const { key } = await import('../../cloudfunctions/family/core/cloudbase')
  const { digest } = await import('../../cloudfunctions/family/handoff/links')
  const ref = 'a'.repeat(48)
  await f.db.run(async (tx) => {
    await tx.put(key('actRef', digest(ref)), { activityId: 'test' })
    await tx.put(key('act', 'test'), {
      kind: 'activity',
      activityId: 'test',
      ownerId: f.author.actorId,
      reference: ref,
      version: 1,
      arrangementRevision: 1,
      revision: 0,
      detail: { title: '徒步', place: '东门', date: '2027-01-02', time: '09:00', hostAlias: '小林' },
      counts: { adults: 0, children: 0 },
      status: 'open'
    })
  })
  const size = f.docs().length
  const result = await f.client('anonymous').call('activity.open', { ref })
  expect(result.total).toBe(0)
  expect(JSON.stringify(result)).not.toMatch(/ownerId|familyId|actorId|reference|rows|members/)
  expect(f.docs()).toHaveLength(size)
})
