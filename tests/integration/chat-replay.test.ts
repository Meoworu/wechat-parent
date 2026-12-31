import { expect, test } from 'vitest'
import { outing } from '../activity-invitation/fixtures'

// SC-004 使用真实命令和串行事务夹具。取消表示停在预览或草稿，未给出最终确认。
for (const action of ['home', 'list', 'activity', 'help'] as const) {
  for (const mode of ['cancel', 'double', 'stale', 'concurrent'] as const) {
    test.each([1, 2, 3, 4, 5])('SC-004 ' + action + ' ' + mode + ' %i', async (n) => {
      const f = await outing(),
        { a, b, task, familyId, source } = f
      const key = 'confirm' + n
      const classPreview = action === 'list' ? await f.preview() : undefined
      const target = { familyId, taskId: task.taskId }
      const help =
        action === 'help'
          ? await a.call('help.prepare', {
              ...target,
              expectedVersion: task.version,
              instruction: '请在东门等',
              operationId: 'prepare'
            })
          : undefined
      const submit = async (operationId: string) => {
        if (action === 'home')
          return (
            await a.call('checklist.claim', {
              familyId,
              sourceId: source.sourceId,
              expectedVersion: 1,
              operationId
            })
          ).copyId
        if (action === 'activity') return (await f.activate(operationId)).activityId
        if (classPreview) return (await a.call('class.activate', { ...classPreview, operationId })).classRef
        return (
          await a.call('help.activate', {
            operationId,
            previewRef: help!.previewRef,
            expectedVersion: help!.version
          })
        ).ref
      }
      const records = () =>
        f
          .docs()
          .filter((d) =>
            action === 'home'
              ? d.sourceId === source.sourceId && d.copyId
              : d.kind === ({ list: 'publication', activity: 'activity', help: 'handoff' } as const)[action]
          )
      if (mode === 'cancel') {
        if (classPreview) await a.call('class.cancel', { ...classPreview, operationId: 'cancel' })
        if (action === 'activity')
          await expect(b.call('activity.open', { ref: f.previewAct.previewRef })).rejects.toThrow()
        if (help) await expect(b.call('help.open', { ref: help.previewRef })).rejects.toThrow()
        expect(records()).toHaveLength(0)
      } else if (mode === 'stale') {
        if (action === 'list' || action === 'home')
          await a.call('source.save', { ...source, familyId, operationId: 'edit', title: '新版春游' })
        else
          await a.call('task.edit', {
            ...target,
            title: '更改活动',
            operationId: 'edit',
            expectedVersion: task.version
          })
        await expect(submit(key)).rejects.toThrow()
        expect(records()).toHaveLength(0)
      } else {
        const [first, second] = await Promise.allSettled([
          submit(key),
          submit(mode === 'double' ? key : 'other' + n)
        ])
        expect(first.status).toBe('fulfilled')
        if (mode === 'double' || second.status === 'fulfilled') expect(second).toEqual(first)
        else
          expect(second.reason.code).toMatch(
            /LINK_UNAVAILABLE|STALE_VERSION|REQUEST_CHANGED|IDEMPOTENCY_CONFLICT/
          )
        if (action === 'home') await submit(key)
        expect(records()).toHaveLength(1)
      }
    })
  }
}
