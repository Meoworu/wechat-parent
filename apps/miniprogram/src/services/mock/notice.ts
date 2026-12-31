import {
  CommandError,
  intentOf,
  questionOf,
  relativeMinutes,
  chatDays,
  normalizeClock,
  times as chatTimes,
  type ChatInput,
  type ChatReply,
  noticeSchema,
  safeParse,
  parse,
  temporaryUpload,
  type Fact,
  type Input
} from '@orange/contracts'
import type { Runtime } from './runtime'
import { newId } from '../write'

export const examples = {
  spring: {
    text: '周三春游，早上 8 点在学校东门集合。请穿运动校服，带水壶和遮阳帽。周二晚 9 点前请家长签好回执。',
    correction: '更正一下，集合时间提前到 7:50，地点不变。'
  },
  conflict: { text: '周三8点集合，周三9点集合，地点另行通知。请穿运动校服。' },
  timeout: { text: '周三春游' }
}

function day(text: string, base: string) {
  if (/下周|下星期/.test(text)) return
  if (/月/.test(text)) return chatDays(text, base)[0]
  const explicit = text.match(/\d{4}-\d{2}-\d{2}/)
  if (explicit) return explicit[0]
  const date = new Date(base + 'T00:00:00Z')
  const weekday = text.match(/(?:周|星期)([日一二三四五六天])/)
  const offset = weekday
    ? ('日一二三四五六'.indexOf(weekday[1].replace('天', '日')) - date.getUTCDay() + 7) % 7
    : text.includes('明天')
      ? 1
      : text.includes('今天')
        ? 0
        : undefined
  if (offset !== undefined) return new Date(+date + offset * 86400000).toISOString().slice(0, 10)
}
function times(text: string) {
  const found = Array.from(
    text
      .replace(/两点/g, '2点')
      .matchAll(/(下午|晚上?|早上|上午)?\s*(\d{1,2})\s*(?:[:：](\d{2})|点(?:(\d{1,2})分?|半)?)/g),
    ([raw, period, hour, min, minutes]) => {
      const h = Number(hour) + (/下午|晚/.test(period) && +hour < 12 ? 12 : 0)
      return (
        String(h).padStart(2, '0') +
        ':' +
        (min || minutes || (raw.endsWith('半') ? '30' : '00')).padStart(2, '0')
      )
    }
  )
  return [...new Set(found)]
}
function clock(values: string[]) {
  return values.length > 1 ? { candidates: values } : { time: values[0] }
}
function location(text: string) {
  return text.match(/(?:香山|学校|校园|小学|幼儿园)?[东南西北正大]门|操场|体育馆|礼堂/)?.[0]
}

// 只回放可辨认的活动事实，未知文本交给家长补录，不把聊天段落当作标题。
function extract(input: Input<'notice.parse'>) {
  const original = input.text.trim()
  const combined =
    input.photo && !/集合|春游|回执/.test(original.replace(/更正.*/g, ''))
      ? examples.spring.text + original
      : original
  const [body, ...changes] = combined.split(/更正|改为|改到/)
  const correction = input.correction?.trim() || changes.join(' ')
  const sentences = body
    .replace(/(回执[^，,。；\n]*)[，,](?=\s*(?:\d{1,4}[月年-]|周|星期|明天|今天))/g, '$1。')
    .split(/[。；;\n！]|[，,](?=[^，,。]*回执)/)
  const receipt = sentences.filter((t) => /回执/.test(t)).join(' ')
  const event = sentences.filter((t) => !/回执/.test(t)).join(' ')
  const title = body.match(/春游|秋游|运动会|家长会|研学|郊游|游泳课|考试|湿地观鸟/)?.[0]
  const fixDeadline = /回执|截止/.test(correction)
  const meetingFix = fixDeadline ? '' : correction
  const date = /下周|下星期/.test(meetingFix)
    ? undefined
    : (day(meetingFix, input.date) ?? day(event, input.date))
  const corrected = times(meetingFix)
  const items: Fact[] = []
  const places = new Set(
    event
      .split(/[，,。\s]/)
      .map(location)
      .filter(Boolean)
  )
  if (/集合|春游|秋游|郊游/.test(event) || (title && times(event).length)) {
    items.push({
      title: '集合',
      kind: 'meeting',
      date,
      ...clock(corrected.length ? corrected : times(event)),
      place: /另行通知|待定/.test(meetingFix)
        ? undefined
        : (location(meetingFix) ?? (places.size > 1 ? undefined : location(event)))
    })
  }
  if (receipt) {
    const fix = fixDeadline ? correction : ''
    items.push({
      title: (/提交/.test(receipt) ? '提交' : '签好') + (title ?? '') + '回执',
      kind: 'deadline',
      date: day(fix, input.date) ?? day(receipt, input.date),
      ...clock(times(fix).length ? times(fix) : times(receipt))
    })
  }
  const clauses = body.split(/[。；，,！\n]/)
  const excluded = (line: string) => /提供|发放|不必|不用|无需|不能|严禁|禁止|不要|不带|请勿|不得/.test(line)
  for (const title of clauses.filter(excluded)) items.push({ title, kind: 'item', date })
  const requirements = clauses.filter((s) => !excluded(s)).join('，')
  if (requirements.includes('校服'))
    items.push({ title: body.includes('运动校服') ? '穿运动校服' : '穿校服', kind: 'item', date })
  const supplies = ['水壶', '遮阳帽', '雨伞', '水杯', '书本', '铅笔', '跳绳', '红领巾'].filter((s) =>
    requirements.includes(s)
  )
  for (const supply of supplies) items.push({ title: '带' + supply, kind: 'item', date })
  if (!items.length && title) items.push({ title, kind: 'item', date })
  const result = safeParse(noticeSchema, { title: (title || '班级') + '清单', items })
  if (!result.success) throw new CommandError('MANUAL_AVAILABLE')
  return result.output
}
export async function parseNotice(runtime: Runtime, input: Input<'notice.parse'>) {
  const uploadId = newId()
  const fault = runtime.parseFault
  runtime.parseFault = undefined
  if (input.photo)
    runtime.uploads.set(
      uploadId,
      parse(temporaryUpload, {
        uploadId,
        ownerId: runtime.actor,
        state: 'prepared',
        objectRef: 'local-' + uploadId,
        expiresAt: new Date(+runtime.now() + 60000).toISOString(),
        attempts: 0
      })
    )
  try {
    return await runtime.run(() => {
      if (fault) throw new CommandError('MANUAL_AVAILABLE')
      return extract(input)
    })
  } finally {
    const record = runtime.uploads.get(uploadId)
    if (record) {
      do {
        record.attempts++
        if (fault === 'cleanup' && record.attempts === 1) {
          record.state = 'retry'
          runtime.cleanupRetries++
        } else runtime.uploads.delete(uploadId)
      } while (runtime.uploads.has(uploadId))
    }
  }
}

// 模拟入口只按明确的活动名拆分回放，未标归属的更正交给家长核对。
export async function parseActivities(runtime: Runtime, input: Input<'notice.parse'>) {
  const groups = new Map<string, string[]>()
  let current = ''
  for (const line of input.text.split(/\n+|。(?=周|星期)/)) {
    const name = line.match(/春游|秋游|运动会|家长会|研学|郊游|游泳课|考试|湿地观鸟/)?.[0]
    current = name ?? current
    if (!groups.has(current)) groups.set(current, [])
    groups.get(current)!.push(line)
  }
  if (groups.size < 2 || input.photo || groups.has(''))
    return { activities: [{ notice: await parseNotice(runtime, input), hints: [] }] }
  const activities: import('@orange/contracts').Activity[] = []
  for (const [name, lines] of groups) {
    const correction = input.correction?.includes(name) ? input.correction : undefined
    const notice = extract({ ...input, text: lines.join('\n'), correction })
    activities.push({ notice, hints: [] })
  }
  return runtime.run(() => ({ activities }))
}

// 只回放明确表达的模拟用例，未识别的内容保留手填入口。
export async function mockChat(runtime: Runtime, x: ChatInput): Promise<ChatReply> {
  const { operationId, partId, segments } = x
  const evidence = segments.map(({ segmentId, text }) => ({ segmentId, start: 0, end: text.length }))
  const text = segments.map((s) => s.text).join('\n')
  type Picked = ChatReply['proposals'][number]
  const result = (...proposals: Picked[]) => runtime.run(() => ({ operationId, partId, proposals }))
  const topic = questionOf(text)
  if (topic) return result({ op: 'query', topic, evidence })
  const verb = text.match(
    /更正|改成|改到|改为|改(?=[零一二两三四五六七八九十\d])|换成|提前|推迟|延后|补充|^再|^还要|^加上|^不用带|^改|取消/
  )
  const conversion = /^(?:我想|想)?叫上朋友(?:一起)?[。！]?$|^请.+代接一次/.test(text)
  const distributesNotice =
    /通知|公告|须知/.test(text) && /领取|分发|各家/.test(text) && intentOf(text) === 'list'
  if (
    (verb && !distributesNotice) ||
    conversion ||
    (/^(?:[东南西北]门[，,]?)?(?:改)?[零一二两三四五六七八九十\d]+点/.test(text) &&
      !/集合|活动|去/.test(text))
  ) {
    const rowKind = /回执|截止/.test(text) ? 'deadline' : 'meeting'
    const changes: Extract<Picked, { op: 'amend' }>['changes'] = []
    const prefix = verb ? text.slice(0, verb.index) : ''
    const selector = prefix.replace(/老师说|时间|地点|[，,]|[东南西北]门/g, '').trim() || undefined
    const target = selector ? text.replace(selector, '') : text
    const t = chatTimes(target),
      d = chatDays(target, x.date),
      place = location(target),
      minutes = relativeMinutes(target)
    if (t.length === 1) changes.push({ action: 'set', field: 'time', value: t[0], rowKind })
    if (minutes) changes.push({ action: 'set', field: 'minutes', value: minutes, rowKind })
    if (d.length === 1) changes.push({ action: 'set', field: 'date', value: d[0], rowKind })
    if (place) changes.push({ action: 'set', field: 'place', value: place, rowKind })
    if (conversion || /改成(?:私人|家庭待办|公共清单|活动邀请|团体活动|请人帮忙)/.test(text))
      changes.push({ action: 'set', field: 'kind', value: intentOf(text) })
    const supply = text.match(/带(?:好|上)?(?:一把|一个)?([^，。！]{1,18})/)
    if (supply)
      changes.push({
        action: /不用带/.test(text) ? 'remove' : 'add',
        field: 'item',
        value: '带' + supply[1],
        rowKind: 'item'
      })
    if (changes.length) return result({ op: 'amend', selector, changes, evidence })
    return result({ op: 'clarify', reason: 'ambiguous', evidence })
  }
  const chunks = text
    .split(/[，,；;。\n]|(?:然后|另外|还有)/)
    .map((s) => s.trim())
    .filter(Boolean)
  const event =
    /买|购|徒步|爬山|游泳|观鸟|野餐|看电影|聚会|接送|接孩子|接大宝|接二宝|代接|代送|看展|打球|羽毛球|去医院|复查|还书|聚餐|读书会|踢球|生日会|逛展|检查|帮我接|接一下|家长会|春游|秋游|运动会|考试|郊游|研学|交作品|交回执/
  const sections: string[] = []
  for (const line of chunks) {
    const last = sections.at(-1)
    const separate =
      last &&
      event.test(last) &&
      event.test(line) &&
      !(/去不了|没法去|没空|赶不上/.test(last) && intentOf(line) === 'help') &&
      !(/回执/.test(last + line) && /春游|秋游|集合|通知/.test(last + line)) &&
      (chatDays(line, x.date).length || intentOf(line) !== 'home' || /买|购|去|接|交/.test(line))
    if (!last || separate) sections.push(line)
    else sections[sections.length - 1] += '，' + line
  }
  const proposals: Picked[] = []
  for (const part of sections) {
    const kind = intentOf(part)
    if (
      kind !== 'help' &&
      /春游|秋游|运动会|郊游|研学|考试|回执|集合/.test(part) &&
      !/徒步|爬山|野餐|游泳|观鸟|约朋友|代接/.test(part)
    ) {
      const notice = await parseNotice(runtime, {
        text: normalizeClock(part),
        date: x.date,
        photo: false,
        timezone: x.timezone
      })
      proposals.push({
        op: 'create',
        kind,
        title: notice.title.replace(/清单$/, ''),
        facts: notice.items.map((f) => ({ ...f, evidence })),
        hints: [],
        evidence
      })
      continue
    }
    if (!event.test(part) && kind === 'home') throw new CommandError('MANUAL_AVAILABLE')
    const lines = part.split('，')
    const request = kind === 'help' ? lines.find((s) => intentOf(s) === 'help') : undefined
    const deadline =
      kind === 'list' &&
      lines.find((s) =>
        /(?:[周期][一二三四五六日天]|[今明后]天|\d+[日号])前(?:请|要|需|务必)?(?:交|提交|上交|完成|带|签)/.test(
          s
        )
      )
    const timing = deadline || part
    const title =
      deadline ||
      normalizeClock(request ?? lines.find((s) => event.test(s)) ?? part)
        .replace(
          /(?:本|这|下)?(?:周|星期)[日一二三四五六天末]|[今明后](?:天|早|晚)|(?:\d+年)?\d+月\d+日?|(?:上午|早上|下午|晚上?)?\s*\d{1,2}(?:点(?:半|\d+分?)?|[:：]\d\d)|约朋友|叫上朋友|带孩子去|[。！？]/g,
          ''
        )
        .replace(/^去/, '')
        .trim()
    if (!title || title.length > 80) throw new CommandError('MANUAL_AVAILABLE')
    const meeting = kind === 'activity' || /集合|徒步|聚会|家长会|游泳|观鸟|野餐|爬山/.test(request ?? part)
    proposals.push({
      op: 'create',
      kind,
      title,
      facts: [
        {
          kind: deadline ? 'deadline' : meeting ? 'meeting' : 'item',
          title: meeting && !deadline ? '集合' : title,
          date: chatDays(timing, x.date)[0],
          place: location(timing),
          ...clock(chatTimes(timing)),
          evidence
        }
      ],
      hints: [],
      evidence
    })
  }
  return result(...proposals)
}
