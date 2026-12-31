import { expect, test } from 'vitest'
import { CommandError, type Bus, type Schedule } from '../../packages/contracts/src'
import { ChatSave } from '../../apps/miniprogram/src/services/chat/save'
import { createCard } from '../../apps/miniprogram/src/services/chat/card'
import { mockChat } from '../../apps/miniprogram/src/services/mock/notice'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { message } from '../chat-to-cards/fixtures'
import { setup } from './schedule-fixture'
test.each(['source.save', 'checklist.claim'])(
  '丢失 %s 回包，核对后续建，双击和过期重试不改进度',
  async (lost) => {
    const { a, b, advance, docs } = setup()
    const session = await a.call('session.open', {}),
      { familyId } = session
    const before = docs()
    const card = createCard('c', (await mockChat(new Runtime(), message())).proposals[0])
    let drop = true
    const bus: Bus = {
      async call(action, x) {
        const value = await a.call(action, x)
        if (drop && action === lost) {
          drop = false
          throw new CommandError('CHECK_STATUS')
        }
        return value
      }
    }
    const save = new ChatSave(bus, session, () => true)
    expect(docs()).toEqual(before)
    const p = save.submit(card)
    expect(save.submit(card)).toBe(p)
    await p
    expect(save.draftRef).toMatch(/^chat_/)
    for (let i = 0; i < 4 && !save.ready; i++) await save.submit(card)
    expect(save.ready).toBe(true)
    const read = async () =>
      ((await a.call('schedule.list', { familyId })) as Schedule).groups.flatMap((g) => g.tasks)
    const tasks = await read()
    expect(tasks).toHaveLength(2)
    const trip = tasks.find((t) => t.checklist?.length)!
    const water = trip.checklist!.find((i) => i.title.includes('水壶'))!
    const caregiverId = (await a.call('family.roster', { familyId })).caregivers[0].caregiverId
    await a.call('assignment.choose', {
      familyId,
      taskId: trip.taskId,
      operationId: 'assign',
      intent: 'once',
      expectedVersion: trip.version,
      caregiverId
    })
    const check = {
      familyId,
      taskId: trip.taskId,
      itemId: water.itemId,
      done: true,
      expectedVersion: 0,
      operationId: 'tick'
    }
    await a.call('task.check', check)
    await a.call('task.check', check)
    advance(86400001)
    await save.submit(card)
    const after = await read()
    expect(after).toHaveLength(2)
    const current = after.find((t) => t.taskId === trip.taskId)!
    expect(current.done).toBe(false)
    expect(current.responsibleCaregiverId).toBe(caregiverId)
    expect(current.checklist?.find((r) => r.itemId === water.itemId)?.done).toBe(true)
    await expect(
      b.call('source.resolveDraft', { familyId, draftRef: save.draftRef, membershipGeneration: 1 })
    ).rejects.toThrow('FORBIDDEN')
  }
)
test('目标代次失效，禁止转存', async () => {
  const { a, docs } = setup()
  const session = await a.call('session.open', {}),
    before = docs()
  const card = createCard('c', (await mockChat(new Runtime(), message())).proposals[0])
  const save = new ChatSave(a, { ...session, membershipGeneration: 2 }, () => true)
  await expect(save.submit(card)).rejects.toThrow('FORBIDDEN')
  expect(docs()).toEqual(before)
})
