// 独立分包不能加载主包。与 aiNoticeInput 共用同一组契约用例。
function object(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key))
}
function text(value, limit = 80) {
  if (typeof value !== 'string') return
  const s = value.trim()
  if (!s || s.length > limit || /住址|住宅|小区|单元|\d+[栋幢室]|(?:cloud|wxfile|file):|[\r\n]/i.test(s)) return
  if (/爸爸|妈妈|奶奶|爷爷|外[公婆]|舅舅|大宝|二宝|我家|装书包|联系方式|微信|电话|手机|@|https?:|[0-9]{7,}/i.test(s.replace(/[\s\-()+]/g, ''))) return
  return s
}
const minute = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
function readRow(row) {
  if (!object(row, ['kind','title','date','time','place','candidates'])) return
  const { kind, date, time, candidates } = row
  const title = text(row.title)
  if (!title || !['meeting','deadline','item'].includes(kind)) return
  const fact = { kind, title }
  if (date !== undefined) {
    if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date)) return
    const day = new Date(date + 'T00:00:00Z')
    if (!Number.isFinite(+day) || day.toISOString().slice(0,10) !== date) return
    fact.date = date
  }
  if (time !== undefined) {
    if (!minute(time)) return
    fact.time = time
  }
  if (row.place !== undefined) {
    fact.place = text(row.place)
    if (!fact.place) return
  }
  if (candidates !== undefined) {
    if (time || !Array.isArray(candidates) || candidates.length < 2 ||
      !candidates.every(minute) || new Set(candidates).size !== candidates.length) return
    fact.candidates = candidates.slice()
  }
  return fact
}
function readInput(input) {
  if (!object(input, ['notice','dateHints']) || !object(input.notice, ['title','items'])) return
  const title = text(input.notice.title)
  const rows = input.notice.items
  if (!title || !Array.isArray(rows) || !rows.length || rows.length > 30) return
  const items = rows.map(readRow)
  if (items.some(row => !row)) return
  const result = { notice: { title, items } }
  if (input.dateHints !== undefined) {
    if (!Array.isArray(input.dateHints) || input.dateHints.length > items.length) return
    const seen = new Set()
    result.dateHints = []
    for (const hint of input.dateHints) {
      if (!object(hint, ['index','label'])) return
      const index = hint.index
      const label = text(hint.label, 20)
      if (!label || !Number.isInteger(index) || !items[index] || items[index].date || seen.has(index)) return
      seen.add(index)
      result.dateHints.push({ index, label })
    }
  }
  return result
}

module.exports = async function draftNotice(input) {
  const verified = readInput(input)
  if (!verified) return { isError: true, content: [{ type: 'text',
    text: '请只提供一项活动的名称和至少一件事项，核对日期、时间并遮挡个人信息。超过 30 件请拆分。' }] }
  const draftRef = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  const payload = { schemaVersion: 1, draftRef, createdAt: new Date().toISOString(), ...verified }
  return {
    isError: false,
    content: [{ type: 'text', text: '请点卡片核对清单，补全待确认项。尚未保存或设置提醒。' }],
    structuredContent: { notice: verified.notice },
    handoff: () => ({ query: 'mode=wechatAI', payload })
  }
}
