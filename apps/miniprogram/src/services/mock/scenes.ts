import {activityGroups,requirementChecks,type Fact,type Task} from '@orange/contracts'
import { initialData } from './store'
import { defaultRoster } from './default-roster'

// 只初始化全新模拟家庭，已存在的旧任务和分工原样保留。
export function groupedSpring(tasks:Task[]){
  const db=scenes(tasks)
  const source=db.sources.find(s=>s.sourceId==='spring-origin')!
  const groups=activityGroups(source.title,source.reviewedItems)
  const activity=groups.find(g=>g.checks.length)!
  const main=tasks.find(t=>t.taskId===source.reviewedItems[activity.index].itemId)!
  main.title=activity.title
  main.checklist=requirementChecks(source.reviewedItems,activity)
  db.tasks=db.tasks.filter(t=>t.copyId!=='spring'||!main.checklist!.some(c=>c.itemId===t.localItemId))
  return db
}
export function scenes(tasks: Task[]) {
  const db = initialData(tasks)
  const updatedAt = '2026-12-29T01:00:00Z'
  const date = '2026-12-30'
  const items: (Fact & { date: string })[] = [
    { title:'集合', date, kind:'meeting', place:'学校东门', time:'07:50' },
    { title:'签好春游回执', date:'2026-12-29', kind:'deadline', time:'21:00' },
    { title:'穿运动校服', date, kind:'item' },
    { title:'带水壶和遮阳帽', date, kind:'item' }
  ]
  const title = '春游清单'
  const sourceId = 'spring-origin'
  db.sources.push({ sourceId, homeFamilyId:'A', authorId:'mock-owner', revision:1, version:1, updatedAt,
    title, reviewedItems:items.map((row,i) => ({ ...row, itemId:['d','a','c','b'][i], scope:'public' })) })
  if (tasks.some(t => t.copyId === 'spring' && t.familyId === 'A')) {
    db.copies.push({ familyId:'A', copyId:'spring', sourceId, sourceRevision:1, state:'ready',
      cursor:4, itemCount:4, version:1, updatedAt })
    const shirt = tasks.find(t => t.taskId === 'c' && t.copyId === 'spring' && t.familyId === 'A')
    if (shirt?.title === '确认大宝穿好运动校服') shirt.title = '穿运动校服'
  }
  db.cards.push({ ref:'class-spring', state:'active', title, sourceId, sourceRevision:1,
    refDigest:'demo', snapshotId:'fixed', publicItems:items })
  const roster = defaultRoster('C',2)
  db.rosters.C = roster
  for (const [i,label] of ['奶奶','舅舅'].entries()) {
    const caregiverId = 'relative-' + i
    roster.children[i].childId = 'demo-child-' + i
    roster.caregivers.push({ caregiverId, familyId:'C', version:1, updatedAt, label })
    db.tasks.push({ familyId:'C', taskId:'demo-' + i, order:tasks.length, version:1, done:false, doneVersion:0,
      updatedAt, localItemId:'demo-' + i, childId:roster.children[i].childId, title:'接孩子放学',
      plannedCaregiverId:caregiverId, assignmentState:'proposed', homeSchedule:{ precision:'minute', time:'16:30', date:'2026-12-29' } })
  }
  db.tasks.push({ familyId:'C', taskId:'long', order:tasks.length, version:1, updatedAt, done:false, doneVersion:0,
    localItemId:'long', title:'和孩子一起核对课外实践活动清单，准备好运动校服、水壶、遮阳帽和已经签字的家长回执',
    homeSchedule:{ precision:'minute', date, time:'07:50' } })
  return db
}
