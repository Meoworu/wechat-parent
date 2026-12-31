import type { Input, TaskExtensions } from '../../../packages/contracts/src'
import { createSchedule } from '../../../apps/miniprogram/src/services/mock/schedule'
import { Store } from '../../../apps/miniprogram/src/services/mock/store'
import { Runtime } from '../../../apps/miniprogram/src/services/mock/runtime'
import { handoffScene, identities, sceneNow } from '../../../apps/miniprogram/src/services/mock/handoff'

export const target = { familyId: 'D', taskId: 'ride' }
export const note = '只在东侧接送区等候'
let n = 0
export const op = () => 'try-' + ++n
export function scene(ext?: TaskExtensions) {
  const store = new Store(handoffScene())
  let now = sceneNow
  function client(who: keyof typeof identities) {
    const rt = new Runtime()
    rt.now = () => new Date(now)
    rt.actor = identities[who]
    const bus = createSchedule(rt, [], ext, undefined, store)
    return { call: bus.call, rt }
  }
  const mom = client('mom'),
    dad = client('dad'),
    admin = client('admin'),
    gran = client('gran'),
    u = client('u'),
    v = client('v')
  const task = () => store.data.tasks[0]
  const view = async () => {
    const x = await admin.call('schedule.list', { familyId: 'D' })
    if (!('groups' in x)) throw Error()
    return x.groups[0]?.tasks[0]
  }
  const prepare = (person = mom, patch: Partial<Input<'help.prepare'>> = {}) =>
    person.call('help.prepare', {
      ...target,
      operationId: op(),
      expectedVersion: task().version,
      instruction: note,
      ...patch
    })
  const activate = (draft: { previewRef: string; version: number }, person = mom) =>
    person.call('help.activate', {
      previewRef: draft.previewRef,
      expectedVersion: draft.version,
      operationId: op()
    })
  const share = async (person = mom) => (await activate(await prepare(person), person)).ref
  const reminder = () => store.data.reminders![0].state
  return {
    mom,
    dad,
    admin,
    gran,
    u,
    v,
    task,
    store,
    view,
    prepare,
    activate,
    share,
    reminder,
    clock: (time: string) => {
      now = Date.parse(time + '+08:00')
    }
  }
}

export type Scene = ReturnType<typeof scene>
export type Person = Scene['u']
export const respond = (person: Person, ref: string, willing = true) =>
  person.call('help.respond', { ref, willing, displayAlias: '舅舅', operationId: op() })
export const review = (s: Scene, person = s.admin) =>
  person.call('help.review', { ...target, requestId: s.task().handoffId! })
export function decision(
  s: Scene,
  mine: import('../../../packages/contracts/src').Offer
): Input<'help.confirm'> {
  return {
    familyId: 'D',
    requestId: s.task().handoffId!,
    responseId: mine.responseId,
    matchCode: mine.matchCode,
    responseVersion: mine.version,
    expectedVersion: 1,
    detailsVersion: s.task().detailsVersion!,
    operationId: op(),
    verified: true
  }
}
export async function take(s: Scene, person = s.u) {
  const ref = await s.share()
  const x = decision(s, (await respond(person, ref)).mine!)
  await s.admin.call('help.confirm', x)
  return ref
}
export function membership(s: Scene, person: Person, join: boolean) {
  const actorId = person.rt.actor
  const list = s.store.data.memberships!
  let m = list.find((m) => m.actorId === actorId && m.familyId === 'D')
  if (!m) {
    m = {
      ...list.find((m) => m.actorId === s.dad.rt.actor)!,
      actorId,
      caregiverId: 'new',
      membershipGeneration: 0
    }
    list.push(m)
    s.store.data.rosters.D.caregivers.push({
      familyId: 'D',
      caregiverId: 'new',
      memberRef: actorId,
      label: '舅舅',
      version: 1,
      updatedAt: s.task().updatedAt
    })
  }
  if (join) m.membershipGeneration++
  m.state = join ? 'active' : 'removed'
}
