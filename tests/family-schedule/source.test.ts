import { expect, test } from 'vitest'
import { copySchema, parse, projectList, publicList, sourceSchema } from '../../packages/contracts/src'

const row = { itemId: 'a', title: '带水壶', kind: 'item', date: '2026-12-30', scope: 'public' }
const base = { sourceId: 's', updatedAt: '2026-12-29T01:00:00Z', version: 1 }
const source = { ...base, title: '春游', revision: 1, authorId: 'a', homeFamilyId: 'A', reviewedItems: [row] }
test('来源需要独立行号，拒绝重复、权限注入和错误范围', () => {
  expect(parse(sourceSchema,source)).toEqual(source)
  for (const other of [row,{ ...row, itemId: 'b', done: false },{ ...row, itemId: 'b', scope: 'any' }])
    expect(() => parse(sourceSchema,{ ...source, reviewedItems: [row,other] })).toThrow()
})
test('公共内容只投影已核对行，排除家庭备注，拦截称呼、联系方式和疑点', () => {
  const data = parse(sourceSchema,{ ...source, reviewedItems: [row,{ ...row, itemId: 'b', scope:'home',title:'晚上装书包' }] })
  expect(projectList(data,[])).toEqual({ title:'春游',items:[{ title:'带水壶',kind:'item',date:row.date }] })
  for (const title of ['妈妈带水壶','请联系 138 0000 0000','乐乐参加']) {
    expect(() => projectList({ ...data, title },['乐乐'])).toThrow('REVIEW_REQUIRED')
  }
  const [first, home] = data.reviewedItems
  for (const reviewedItems of [[home],[{ ...first, date:undefined }]]) {
    expect(() => projectList({ ...data, reviewedItems },[])).toThrow('REVIEW_REQUIRED')
  }
  expect(() => parse(publicList,{ title:'春游',items:[row] })).toThrow()
})
test('副本固定版本、游标与就绪状态一致', () => {
  const copy = { ...base, copyId:'c', familyId:'A', sourceRevision:1, itemCount:4, cursor:3, state:'creating' }
  expect(parse(copySchema,copy)).toEqual(copy)
  for (const cursor of [-1,3,5]) expect(() => parse(copySchema,{ ...copy, state:'ready', cursor })).toThrow()
})

import { createSchedule } from '../../apps/miniprogram/src/services/mock/schedule'
import { Runtime } from '../../apps/miniprogram/src/services/mock/runtime'
test('08 预览不领取，返回取消，改版后旧预览不可激活，自用重试不重建', async () => {
  const runtime = new Runtime()
  const bus = createSchedule(runtime, [])
  const familyId = 'A'
  const review = await bus.call('source.save', { familyId, operationId:'save', revision:0, title:'春游',
    reviewedItems: [{ ...row, kind:'item', scope:'public' },{ ...row, itemId:'b', kind:'item', scope:'home', title:'妈妈装书包' }] })
  const target = { familyId, sourceId:review.sourceId, expectedVersion:1 }
  const preview = await bus.call('class.preview',{ ...target, operationId:'p' })
  expect(preview.list.items).toHaveLength(1)
  expect(await bus.call('schedule.list',{ familyId })).toMatchObject({ groups:[] })
  const activate = { familyId, previewRef:preview.previewRef, operationId:'activate',expectedVersion:1 }
  await bus.call('class.cancel',{ ...activate, operationId:'cancel' })
  await expect(bus.call('class.activate',activate)).rejects.toThrow('LINK_UNAVAILABLE')
  const next = await bus.call('class.preview',{ ...target, operationId:'p2' })
  await bus.call('source.save',{ ...review, familyId, title:'郊游', operationId:'edit' })
  await expect(bus.call('class.activate',{ ...activate, previewRef:next.previewRef })).rejects.toThrow()
  const claim = { ...target, expectedVersion:2, operationId:'c' }
  const first = await bus.call('checklist.claim',claim)
  expect((await bus.call('checklist.claim',{ ...claim, operationId:'c2' })).copyId).toBe(first.copyId)
  const list = await bus.call('schedule.list',{ familyId })
  expect('groups' in list && list.groups[0].tasks).toHaveLength(2)
  runtime.actor = 'mock-grandma'
  await expect(bus.call('source.read',{ familyId, sourceId:review.sourceId })).rejects.toThrow('FORBIDDEN')
})
