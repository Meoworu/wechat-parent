import { expect, test } from 'vitest'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'

test('空家庭、管理员自绑、无权操作和移除称呼', async () => {
  const runtime = new Runtime()
  runtime.actor = 'mock-b'
  const bus = createSchedule(runtime, [])
  const familyId = 'B'
  const roster = await bus.call('family.roster',{ familyId })
  expect(roster.children).toHaveLength(0)
  expect(roster.caregivers.map(c => c.label).sort()).toEqual(['妈妈','爸爸'])
  const x = { familyId, operationId:'me', expectedVersion:1, caregiverId:roster.caregivers[0].caregiverId }
  await bus.call('caregiver.bindSelf',x)
  await expect(bus.call('caregiver.remove',{ ...x, operationId:'remove',expectedVersion:2 })).rejects.toThrow('FORBIDDEN')
  await expect(bus.call('caregiver.bindSelf',{ ...x, caregiverId:roster.caregivers[1].caregiverId, operationId:'change' })).rejects.toThrow('FORBIDDEN')
  runtime.actor = 'mock-b-member'
  await expect(bus.call('child.save',{ familyId, operationId:'child', nickname:'小宝', expectedVersion:0 })).rejects.toThrow('FORBIDDEN')
  await expect(bus.call('family.roster',{ familyId:'A' })).rejects.toThrow('FORBIDDEN')
})
test('12–14 改名关联不变，移除后不丢进度，同名新人不继承', async () => {
  const bus = createSchedule(new Runtime())
  const familyId = 'A'
  const roster = await bus.call('family.roster',{ familyId })
  const childId = roster.children[0].childId
  const caregiverId = 'mom'
  const base = { familyId, expectedVersion:1 }
  await bus.call('child.save',{ ...base, childId, operationId:'rename', nickname:'乐乐' })
  await bus.call('caregiver.save',{ ...base, caregiverId, operationId:'rename2', label:'小姨' })
  const result = await bus.call('task.setDone',{ familyId, operationId:'check', taskId:'c', expectedVersion:0, done:true })
  expect(result.task).toMatchObject({ childName:'乐乐', caregiverLabel:'小姨' })
  await bus.call('child.remove',{ familyId, childId, operationId:'del', expectedVersion:2 })
  await bus.call('caregiver.remove',{ familyId, caregiverId, operationId:'del2', expectedVersion:2 })
  await bus.call('caregiver.save',{ familyId, label:'小姨', operationId:'again', expectedVersion:0 })
  const after = await bus.call('operation.status',{ familyId, targetId:'c', operationId:'check' })
  expect(after?.task.done).toBe(true)
  expect(after?.task.childId).toBeUndefined()
  expect(after?.task.caregiverLabel).toBeUndefined()
  expect(after?.task.title).not.toContain('大宝')
  await expect(bus.call('schedule.list',{ familyId,childId })).rejects.toThrow('FORBIDDEN')
})

import { Draft } from '../../apps/miniprogram/src/pages/task/draft'
import { displayTitle } from '../../apps/miniprogram/src/components/time'
test('13 同一副本两名孩子接送任务独立，接送只记录计划人', async () => {
  const runtime = new Runtime()
  const bus = createSchedule(runtime)
  const familyId = 'A'
  const input = { familyId, expectedVersion:0 }
  await bus.call('child.save',{ ...input,nickname:'二宝',operationId:'kid' })
  await bus.call('caregiver.save',{ ...input,label:'奶奶',operationId:'grandma' })
  const { children,caregivers } = await bus.call('caregiver.save',{ ...input,label:'舅舅',operationId:'uncle' })
  for (const [i,child] of children.entries()) {
    const draft = new Draft(bus,familyId,runtime.today(),undefined,'spring')
    const choice = { childId:child.childId, caregiverId:caregivers[i+2].caregiverId }
    const result = await draft.submit('接送',draft.plan,choice)
    expect(result.task.assignmentState).toBe('proposed')
    expect(result.task.responsibleCaregiverId).toBeUndefined()
    expect(result.task.caregiverLabel).toBe(['奶奶','舅舅'][i])
    if (!i) await bus.call('task.setDone',{ ...input, taskId:result.task.taskId, operationId:'done',done:true })
  }
  for (const [i,child] of children.entries()) {
    const list = await bus.call('schedule.list',{ familyId,childId:child.childId })
    expect('groups' in list && list.groups.flatMap(g => g.tasks).filter(t => t.title === '接送').map(t => t.done)).toEqual([!i])
  }
})
test('14 校服称呼随孩子变化，分工单独选择或清空，拒绝孩子当负责人', async () => {
  const runtime = new Runtime()
  const bus = createSchedule(runtime)
  const familyId = 'A'
  const draft = new Draft(bus,familyId,runtime.today())
  const { task } = await draft.submit('穿运动校服',draft.plan,{ childId:'child-1',caregiverId:'mom' })
  expect(displayTitle(task)).toBe('确认大宝穿好运动校服')
  const edit = new Draft(bus,familyId,runtime.today(),task)
  const next = await edit.submit(task.title,edit.plan,{})
  expect(next.task.childId).toBeUndefined()
  expect(next.task.caregiverLabel).toBeUndefined()
  await expect(bus.call('assignment.choose',{ familyId,taskId:task.taskId,expectedVersion:next.task.version,
    caregiverId:'child-1',operationId:'invalid',intent:'once' })).rejects.toThrow('FORBIDDEN')
})

test('选中孩子移除后回到全部视图，改名继承原任务，跨家庭不能更改负责人', async () => {
  const { HomeState } = await import('../../apps/miniprogram/src/pages/home/state')
  const runtime = new Runtime()
  const bus = createSchedule(runtime)
  const home = new HomeState(bus,runtime.session(),()=>{})
  const familyId = 'A'
  const result = await bus.call('child.save',{familyId,operationId:'add',nickname:'妹妹',expectedVersion:0})
  const childId = result.children[1].childId
  await home.refresh(childId)
  expect(home.remaining).toBe(0)
  await bus.call('child.remove',{familyId,childId,operationId:'remove',expectedVersion:1})
  await home.refresh(childId)
  expect(home.remaining).toBe(2)
  expect(home.childId).toBeUndefined()
  await expect(bus.call('assignment.choose',{ familyId,taskId:'a',caregiverId:'B-dad',intent:'once',
    expectedVersion:1,operationId:'wrong' })).rejects.toThrow('FORBIDDEN')
})
