import type { Notice, Hint, Preference, PreparationDraft, Suggestion } from '@orange/contracts'

// 先把事实转为条件，再按动作的前提、已有物品和排除条件组合。线索只引用同组事实。
export function prepare(
  notice: Notice,
  hints: Hint[] = [],
  childId?: string,
  preferences: Preference[] = [],
  today?: string
) {
  const { title, items } = notice
  const facts = items.map((i) => i.title).join('，')
  const text = [title, facts, ...items.map((i) => i.place)].join('，')
  const clues = hints.filter((h) => items[h.index])
  const has = (kind: Hint['kind']) => clues.some((h) => h.kind === kind)
  const meeting = items.find((i) => i.kind === 'meeting')
  const date = meeting ? meeting.date : items.find((i) => i.kind === 'item')?.date
  const scene: PreparationDraft['scene'] = /游泳|泳课/.test(text)
    ? 'swimming'
    : /家长会/.test(text)
      ? 'meeting'
      : /春游|秋游|郊游|研学|远足/.test(text)
        ? 'outing'
        : /运动会|田径/.test(text)
          ? 'sports'
          : /考试|测验|期末考/.test(text)
            ? 'exam'
            : 'other'
  const decisions: Suggestion[] = []
  const result = { scene, childId, decisions }
  if (
    !meeting &&
    (items.every((i) => i.kind === 'deadline' || /回执|缴费|线上提交|交心得/.test(i.title)) ||
      /线上提交|仅提交/.test(text))
  )
    return result
  const outdoor =
    !has('indoor') &&
    !/全程室内/.test(text) &&
    (has('outdoor') || scene === 'outing' || /湿地|户外|操场|公园|登山|野外|沙滩|露营/.test(text))
  const sport = scene === 'sports' || has('exertion') || /长跑|徒步|球赛|骑行/.test(text)
  const wet = scene === 'swimming' || has('wet') || /涉水|戏水|水上训练/.test(text)
  const early = has('early') || !!(meeting?.time && meeting.time < '09:00') || /清晨|早上|早晨/.test(text)
  const excluded = [
    ...facts
      .split(/[，。；,]/)
      .filter((s) => /提供|发放|不必|不用|无需|不能|严禁|禁止|不要|不带|请勿|不得/.test(s)),
    ...clues.filter((h) => h.kind === 'provided' || h.kind === 'forbidden').map((h) => h.subject ?? '')
  ].join('，')
  const before = date && new Date(Date.parse(date + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
  const seen = new Set<string>()
  function add(
    action: Suggestion['action'],
    phase: Suggestion['phase'],
    label: string,
    reason: string,
    exists: RegExp,
    blocked = exists
  ) {
    if (seen.has(action) || exists.test(facts) || blocked.test(excluded)) return
    const pref = preferences.find((p) => p.childId === childId && p.scene === scene && p.action === action)
    const conflicts = (s: string) =>
      (/伞/.test(s) && /伞/.test(excluded)) ||
      Array.from(s).some((_, i) => i > 0 && excluded.includes(s.slice(i - 1, i + 1)))
    const personalized = pref && !conflicts(pref.title) && !facts.includes(pref.title)
    if (decisions.some((d) => d.title === (personalized ? pref.title : label))) return
    const when = phase === 'before' ? before : date
    const late = !!(today && when && when < today)
    decisions.push({
      actionKey: [childId ?? 'all', action, phase].join('_'),
      action,
      phase,
      title: personalized ? pref.title : label,
      reason: late ? '准备时间已过，现在核对' : personalized ? '按我家偏好' : reason,
      date: late ? today : when,
      state: 'kept'
    })
    seen.add(action)
  }
  if ((outdoor || sport || early) && !wet && scene !== 'meeting' && scene !== 'exam')
    add('bag', 'before', '检查书包', '前一晚按清单装好，出门更从容', /检查书包|装好书包/, /书包|背包/)
  if (outdoor && scene === 'outing')
    add('gear', 'before', '检查背包肩带和拉链', '外出要背一段路', /肩带|拉链/, /背包|书包/)
  if (scene === 'meeting') {
    add('care', 'before', '提前安排孩子照护', '参会期间需要有人照看', /照护|照看|托管/)
    add('questions', 'before', '记下想问老师的问题', '方便当面沟通', /问题|提问/)
    add('calendar', 'before', '核对参会时间与家人日程', '给参会留出时间', /日程|时间冲突/)
  }
  if (scene === 'exam') {
    add('study', 'before', '安排复习', '提前梳理重点', /复习/)
    add('sleep', 'before', '安排好睡觉时间', '考试前保证休息', /作息|早睡|睡觉/)
    add('stationery', 'before', '检查文具', '提前试写，检查余量', /文具|铅笔|橡皮/)
    add('papers', 'before', '核对是否需要证件', '以老师通知为准', /证件|准考证/)
  }
  if (scene === 'swimming') {
    add('swimsuit', 'before', '装好泳衣', '下水前换装', /泳衣|泳装|泳裤/)
    add('goggles', 'before', '准备泳镜', '下水时使用', /泳镜|泳眼镜/)
  }
  if (wet) add('towel', 'before', '准备浴巾', '上岸后擦干', /浴巾|毛巾/)
  if (wet || sport || has('messy'))
    add('change', 'before', '装好换洗衣物', wet ? '湿衣服要及时换下' : '活动后方便更换', /换洗|替换衣|备用衣/)
  if (sport) add('shoes', 'before', '检查运动鞋', '确认鞋底和鞋带完好', /运动鞋|跑鞋/)
  if (has('fragile')) add('protect', 'departure', '备好防压收纳盒', '方便带回易碎作品', /收纳盒|保护盒/)
  if (outdoor || sport) {
    add(
      'water',
      'departure',
      '装好饮用水',
      '途中方便补水',
      /带水(?!壶|杯)|装好水|饮用水|矿泉水|自备水(?!壶|杯)/,
      /水壶|水杯|饮用水|矿泉水|带水|供水/
    )
    if (outdoor) add('sun', 'departure', '准备防晒用品', '户外活动注意遮护', /防晒|遮阳帽|太阳帽/)
    add('break', 'during', '休息时提醒孩子喝水', '活动中及时补水', /喝水|补水/, /饮水|喝水|补水/)
  }
  if (wet)
    add(
      'dry',
      'after',
      scene === 'swimming' && !/泳衣/.test(excluded) ? '晾晒泳衣' : '晾晒湿衣物',
      '避免湿衣物闷在包里',
      /晾晒|晾干/
    )
  if (has('messy')) add('clean', 'after', '清洁用过的工具', '及时洗去残留', /清洁|清洗/)
  if (outdoor)
    add('return', 'after', '清空背包，检查随身物品', '整理带回的东西', /清空背包|整理背包/, /背包|书包/)
  return result
}
