import {times,explicitDate} from '@orange/contracts'
import {
  CommandError,
  noticeRequest,
  noticeSchema,
  safeParse,
  type Input,
  type Notice
} from '@orange/contracts'
import { ensure } from '../family/core/cloudbase'
export function parseInput(value: unknown) {
  const r = safeParse(noticeRequest, value)
  ensure(
    r.success &&
      r.output.timezone === 'Asia/Shanghai' &&
      r.output.text.length + (r.output.correction?.length ?? 0) <= 6000,
    'INVALID_INPUT'
  )
  return r.output
}
type Request = Input<'notice.parse'>
export function validate(raw: unknown, x: Request): Notice {
  // 只规范模型的显示格式，保留未知字段供严格白名单拒绝。
  if (raw && typeof raw === 'object' && 'items' in raw && Array.isArray(raw.items)) {
    for (const item of raw.items) {
      if (!item || typeof item !== 'object') continue
      if (typeof item.time === 'string') item.time = item.time.replace('：', ':').replace(/^(\d):/, '0$1:')
      if (typeof item.date === 'string') item.date = item.date.replace(/-(\d)(?=-|$)/g, '-0$1')
      for (const k of ['date', 'time', 'place', 'candidates'])
        if (item[k] === null || item[k] === '') delete item[k]
    }
  }
  const r = safeParse(noticeSchema, raw)
  ensure(r.success && r.output.items.length <= 30 && r.output.title.length <= 80, 'MANUAL_AVAILABLE')
  const { items } = r.output
  const [body, ...changes] = x.text.split(/更正|改为|改到/)
  const correction = changes.join(' ') + ' ' + (x.correction ?? '')
  const meetings = items.filter((i) => i.kind === 'meeting')
  const event = body
    .split(/[。；;\n！]|[，,](?=[^，,。]*回执)/)
    .filter((s) => !/回执|截止/.test(s))
    .join(' ')
  const fix = /回执|截止/.test(correction) ? [] : times(correction)
  const known = times(event)
  for (const row of items) {
    ensure(
      row.title.length <= 120 && (!row.candidates || new Set(row.candidates).size > 1),
      'MANUAL_AVAILABLE'
    )
    if (!x.photo) {
      if (row.time && !times(x.text + ' ' + correction).includes(row.time)) delete row.time
      if (row.place && !body.includes(row.place) && !correction.includes(row.place)) delete row.place
      if (
        !/今天|明天|后天|周|星期|\d月|\d-\d/.test(body + correction) ||
        /下周|下星期/.test(body + correction)
      )
        delete row.date
      if (row.kind === 'meeting') {
        if (fix.length === 1 && meetings.length === 1 && /集合|提前|推迟/.test(correction)) {
          row.time = fix[0]
          delete row.candidates
        } else if (known.length > 1 && (meetings.length === 1 || /集合.*集合/.test(event)) && !fix.length) {
          delete row.time
          row.candidates = known
        }
        if (/地点另行通知|地点待定/.test(event + correction)) delete row.place
      }
    }
  }
  return r.output
}
export async function runModel(x: Request, call: () => Promise<unknown>) {
  try {
    return validate(await call(), x)
  } catch {
    throw new CommandError('MANUAL_AVAILABLE')
  }
}

export function imageContent(image: unknown) {
  ensure(typeof image === 'string' && image.length <= 790000 && image.length >= 8, 'INVALID_INPUT')
  const bytes = Buffer.from(image, 'base64')
  const mime =
    bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
      ? 'jpeg'
      : bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
        ? 'png'
        : null
  ensure(mime && bytes.toString('base64') === image, 'INVALID_INPUT')
  return 'data:image/' + mime + ';base64,' + image
}

import {
  calendarDay,
  activitiesSchema,
  hintSchema,
  type Activity,
  type Fact,
  type Hint
} from '@orange/contracts'

export const linesFor = (x: Request) =>
  [x.text, x.correction]
    .filter(Boolean)
    .join('\n')
    .split(/\n+|(?<=[。；！？])/)
    .map((t) => t.trim())
    .filter(Boolean)
function deduplicate(rows: Fact[]) {
  const result: Fact[] = []
  for (const row of rows) {
    const normalize = (s: string) => s.replace(/[\s，。、！]|请|务必|携带|带好|自带|带上|^带|^穿好/g, '')
    const prior = result.find(
      (i) =>
        i.kind === row.kind &&
        i.date === row.date &&
        normalize(i.title) === normalize(row.title) &&
        i.place === row.place
    )
    if (!prior) {
      result.push(row)
      continue
    }
    const choices = [
      ...new Set(
        [...(prior.candidates ?? []), ...(row.candidates ?? []), prior.time, row.time].filter(
          (t): t is string => !!t
        )
      )
    ]
    if (choices.length > 1) {
      delete prior.time
      prior.candidates = choices
    } else if (choices[0]) prior.time = choices[0]
  }
  return result
}
function hintsFor(input: unknown, items: Fact[]): Hint[] {
  if (!Array.isArray(input)) return []
  return input.slice(0, 30).flatMap((raw) => {
    const r = safeParse(hintSchema, raw)
    if (!r.success) return []
    const h = r.output,
      fact = items[h.index]
    if (!fact) return []
    if (h.kind === 'provided' || h.kind === 'forbidden') {
      if (!h.subject || !fact.title.includes(h.subject)) return []
      if (
        h.kind === 'provided'
          ? !/提供|发放|无需自带/.test(fact.title)
          : !/禁止|不得|不带|不能|请勿|不要|严禁/.test(fact.title)
      )
        return []
    } else if (h.subject || /取消|不去|改为线上|如果|雨天改/.test(fact.title)) return []
    return [h]
  })
}
// 仅用当前活动中能唯一定位的原文补齐结构化字段，冲突不选边。
function anchorFacts(notice: Notice, body: string, fix: string, base: string) {
  const sentences = body.split(/[。；;！\n]|[，,](?=[^，,。]*回执)/)
  const deadline = /回执|截止|最晚|上交/
  const due = sentences.filter((s) => deadline.test(s)).join(' ')
  const event = sentences.filter((s) => !deadline.test(s)).join(' ')
  const meeting = notice.items.filter((r) => r.kind === 'meeting')
  const deadlines = notice.items.filter((r) => r.kind === 'deadline')
  const eventDate = explicitDate(!deadline.test(fix) ? fix : '', base) ?? explicitDate(event, base)
  const dates = notice.items.filter((i) => i.kind === 'meeting' && i.date).map((i) => i.date)
  for (const row of notice.items) {
    if (row.kind === 'deadline') {
      if (deadlines.length !== 1) continue
      const revised = deadline.test(fix) ? fix : ''
      const known = times(revised).length ? times(revised) : times(due)
      if (known.length === 1) {
        row.time = known[0]
        delete row.candidates
      }
      if (known.length > 1) {
        delete row.time
        row.candidates = known
      }
      row.date = explicitDate(revised, base) ?? explicitDate(due, base) ?? row.date
      if (/回执/.test(row.title) && /\d/.test(row.title) && /签/.test(row.title)) row.title = '签好回执'
    } else if (meeting.length <= 1) {
      if (eventDate) row.date = eventDate
      else if (!row.date && dates.length === 1) row.date = dates[0]
      if (row.kind !== 'meeting') continue
      const known = times(event)
      if (known.length === 1 && !row.time && !row.candidates && !times(fix).length) row.time = known[0]
      if (!row.place && !/地点另行通知|地点待定/.test(event + fix)) {
        const place = event.match(/在([^，。；、\s]{1,18}?)集合/)
        if (place && !/\d|点|提前|推迟/.test(place[1])) row.place = place[1]
      }
      if (row.place && row.time && row.date && row.title.endsWith('集合') && /\d/.test(row.title))
        row.title = '集合'
    }
  }
}

export async function runActivities(x: Request, call: () => Promise<unknown>) {
  try {
    const raw = await call()
    if (!raw || typeof raw !== 'object' || !('activities' in raw))
      return { activities: [{ notice: validate(raw, x), hints: [] as Hint[] }] }
    ensure(Array.isArray(raw.activities) && raw.activities.length <= 8 && Object.keys(raw).length === 1)
    const lines = linesFor(x),
      used = new Set<number>(),
      groups: Activity[] = []
    const multiple = raw.activities.length > 1
    for (const group of raw.activities) {
      ensure(group && Object.keys(group).every((k) => ['notice', 'hints', 'lines'].includes(k)))
      const indices: number[] = multiple ? group.lines : lines.map((_, i) => i)
      ensure(Array.isArray(indices) && (indices.length || x.photo))
      for (const i of indices) {
        ensure(Number.isSafeInteger(i) && lines[i] && !used.has(i))
        used.add(i)
      }
      const selected = indices
        .slice()
        .sort((a, b) => a - b)
        .map((i) => lines[i])
      const text = selected.join('\n')
      if (multiple && !x.photo) {
        for (const sibling of raw.activities) {
          if (sibling === group) continue
          const name = sibling.notice.title.replace(/通知|清单/g, '')
          if (name.length >= 2 && text.includes(name)) throw Error()
        }
      }
      const facts = group.notice.items as Fact[]
      ensure(Array.isArray(facts) && facts.length <= 30)
      const hints = hintsFor(group.hints, facts)
      const items = deduplicate(facts)
      const isCorrection = (s: string) =>
        s === x.correction ||
        /^(更正|改为|改到)/.test(s) ||
        (!times(s.split(/更正/)[0]).length && s.includes('更正'))
      const correction = selected.filter(isCorrection).join(' ')
      const body = selected.filter((s) => !isCorrection(s)).join('\n')
      const notice = validate({ ...group.notice, items }, { ...x, text: body, correction })
      // 多场通知末尾没有明确指向的更正，只列候选，不采信模型自行选定的一组。
      const ambiguous =
        multiple &&
        correction &&
        times(correction).length &&
        !correction.includes(notice.title.replace(/清单|通知/g, '')) &&
        !/回执|截止/.test(correction)
      if (!x.photo) {
        for (const i of notice.items) {
          if (i.candidates && !i.candidates.every((c) => times(text).includes(c))) delete i.candidates
          if (
            i.kind === 'deadline' &&
            /回执|截止/.test(correction) &&
            times(correction).length === 1 &&
            items.filter((r) => r.kind === 'deadline').length === 1
          ) {
            i.time = times(correction)[0]
            delete i.candidates
          }
        }
      }
      if (!x.photo) anchorFacts(notice, body, correction, x.date)
      if (ambiguous) {
        for (const row of notice.items.filter((i) => i.kind === 'meeting')) {
          const options = [...new Set([...times(body), ...times(correction)])]
          delete row.time
          if (options.length > 1) row.candidates = options
        }
      }
      groups.push({
        notice,
        hints: hints.flatMap((h) => {
          const index = items.indexOf(facts[h.index])
          return index < 0 ? [] : [{ ...h, index }]
        })
      })
    }
    ensure(used.size === lines.length)
    const result = safeParse(activitiesSchema, { activities: groups })
    ensure(result.success)
    return result.output
  } catch {
    throw new CommandError('MANUAL_AVAILABLE')
  }
}
