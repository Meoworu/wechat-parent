import { test, expect, vi } from 'vitest'
import { parseInput, validate, runModel } from '../../cloudfunctions/parse-notice/notice'
import { cleanup } from '../../cloudfunctions/maintenance/uploads'
import { imageContent } from '../../cloudfunctions/parse-notice/notice'
const input = {
  text: '周三8点集合，周三9点集合，地点另行通知。',
  date: '2026-12-29',
  photo: false,
  timezone: 'Asia/Shanghai'
}
const notice = {
  title: '春游',
  items: [{ title: '集合', kind: 'meeting', time: '08:00', date: '2026-12-30' }]
}
test('01–04 纠正旧时间、冲突、空白、非法输出与失败恢复', async () => {
  expect(() => parseInput({ ...input, text: ' ' })).toThrow()
  expect(() => validate({ ...notice, actorId: 'b' }, input)).toThrow()
  expect(() =>
    validate({ ...notice, items: [{ title: '集合', kind: 'meeting', date: '2026-02-29' }] }, input)
  ).toThrow()
  expect(validate(notice, input).items[0]).toMatchObject({ candidates: ['08:00', '09:00'] })
  const edited = validate(notice, {
    ...input,
    text: '周三早上8点集合',
    correction: '更正，集合时间提前到7:50'
  })
  expect(edited.items[0].time).toBe('07:50')
  await expect(
    runModel(input, async () => {
      throw Error('secret')
    })
  ).rejects.toThrow('MANUAL_AVAILABLE')
})
test('05 清理失败后恢复，不丢清理责任', async () => {
  const remove = vi.fn().mockRejectedValueOnce(Error()).mockResolvedValueOnce(undefined)

  await cleanup(remove)

  await cleanup(remove)
  expect(remove).toHaveBeenCalledTimes(2)
})
test('模型单数字小时规范化不改日期，无效时刻拒绝', () => {
  const raw = (time: string) => ({
    title: '会议',
    items: [{ title: '学校集合', kind: 'meeting', time, date: '2026-12-30' }]
  })
  expect(validate(raw('7:50'), { ...input, text: '周三7:50集合' }).items[0].time).toBe('07:50')
  expect(() => validate(raw('25:00'), input)).toThrow()
})
test('只允许当次函数内存中的 JPEG/PNG，不使用外链或客户端路径', () => {
  expect(imageContent('iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=')
  expect(() => imageContent('https://invalid.example')).toThrow()
  expect(() => imageContent('iVBORw0KGgo=' + 'x'.repeat(790000))).toThrow()
})
