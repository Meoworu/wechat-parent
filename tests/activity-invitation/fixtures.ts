import data from '../../specs/004-activity-invitation/contracts/cases.json'
import { setup } from '../integration/schedule-fixture'
export const cases = data
export async function fixture() {
  const f = setup()
  f.advance(Date.parse(data.asOf) - f.now())
  const [author, guest, visitor] = await Promise.all([f.a, f.b, f.c].map((b) => b.call('session.open', {})))
  const familyId = author.familyId
  const source = await f.a.call('source.save', {
    familyId,
    operationId: 'source',
    title: '春游',
    revision: 0,
    reviewedItems: [
      {
        itemId: 'meeting',
        scope: 'public',
        kind: 'meeting',
        title: '集合',
        date: '2027-01-02',
        time: '08:00',
        place: '学校东门'
      },
      { itemId: 'private', scope: 'home', kind: 'item', title: '妈妈装书包' },
      ...['水壶', '帽子', '运动服', '回执'].map((title, index) => ({
        itemId: 'r' + index,
        title,
        scope: 'public' as const,
        kind: 'item' as const,
        date: '2027-01-02'
      }))
    ]
  })
  async function preview(n = 'one', legacy = false, expectedVersion = 1) {
    const x = {
      familyId,
      operationId: 'preview' + n,
      sourceId: source.sourceId,
      expectedVersion,
      ...(legacy ? {} : { disclosureVersion: 1 as const })
    }
    const p = await f.a.call('class.preview', x)
    return { familyId, operationId: 'activate' + n, expectedVersion, previewRef: p.previewRef }
  }
  async function publish(n = 'one', legacy = false, version = 1) {
    return f.a.call('class.activate', await preview(n, legacy, version))
  }
  return { ...f, familyId, source, guest, author, visitor, preview, publish }
}
export async function outing() {
  const f = await fixture()
  const { a, familyId } = f
  const source = await a.call('source.save', {
    familyId,
    operationId: 'outing',
    title: data.activity.title,
    revision: 0,
    reviewedItems: [
      {
        scope: 'home',
        itemId: 'mountain',
        kind: 'meeting',
        title: '集合',
        date: data.activity.date,
        time: data.activity.time,
        place: data.activity.place
      }
    ]
  })
  await a.call('checklist.claim', {
    familyId,
    sourceId: source.sourceId,
    expectedVersion: 1,
    operationId: 'own'
  })
  const list = await a.call('schedule.list', { familyId })
  if (!('groups' in list)) throw Error()
  const task = list.groups.flatMap((g) => g.tasks).find((t) => t.localItemId === 'mountain')!
  const draft = {
    familyId,
    taskId: task.taskId,
    taskVersion: task.version,
    publicFields: data.activity,
    operationId: 'preview'
  }
  const preview = await a.call('activity.preview', draft)
  const activate = (operationId = 'activate', p = preview) =>
    a.call('activity.publish', {
      familyId,
      operationId,
      previewRef: p.previewRef,
      expectedVersion: p.version
    })
  return { ...f, task, draft, previewAct: preview, activate }
}
