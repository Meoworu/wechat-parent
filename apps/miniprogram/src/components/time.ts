import { phaseNames, taskDate, type ScheduleTime, type TaskView } from '@orange/contracts'

export function homeTime(plan: ScheduleTime) {
  if (plan.precision === 'minute') return plan.time
  return plan.precision === 'period' ? plan.period : ''
}
export function teacherTime(facts: TaskView['sourceFacts']) {
  if (!facts?.time) return ''
  return facts.time + (facts.kind === 'deadline' ? ' 前' : '')
}
function meetingPlace(place: string) {
  return /集合[。！!]?$/u.test(place) ? place : place + '集合'
}
export function timeLabels(task: TaskView, overdue = false) {
  const { homeSchedule: plan, sourceFacts: facts } = task
  const labels: string[] = []
  const original = taskDate(task)
  if (overdue && original) labels.push(original.slice(5).replace('-', '/'))
  if (plan) {
    const time = homeTime(plan)
    labels.push(time ? time + ' · 我家安排' : '我家安排')
  }
  if (facts?.privateNote && facts.phase) labels.push(phaseNames[facts.phase] + ' · 仅我家')
  const teacher = teacherTime(facts)
  if (teacher) {
    const date = facts?.date
    const prefix = plan && date && date !== plan.date ? date.slice(5).replace('-', '/') + ' ' : ''
    labels.push(prefix + teacher)
  }
  if (facts?.kind === 'meeting' && facts.place && task.title !== '集合' && !task.title.includes(facts.place))
    labels.push(task.title.includes('集合') ? facts.place : meetingPlace(facts.place))
  if (!plan && !facts?.date) labels.push('日期待确认')
  return labels
}

export function displayTitle(task: TaskView) {
  const name = task.childId && task.childName
  const place = task.sourceFacts?.place
  const title = task.title === '集合' && place ? '到' + meetingPlace(place) : task.title
  if (!name) return title
  if (task.title === '穿运动校服') return '确认' + name + '穿好运动校服'
  if (title.includes(name)) return title
  return name + ' · ' + title
}
