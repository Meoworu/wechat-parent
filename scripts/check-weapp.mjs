import { existsSync, readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { join } from 'node:path'

const mock = process.argv.includes('--mock')
const dir = join('apps/miniprogram', mock ? 'dist-mock' : 'dist')
const read = (file) => readFileSync(join(dir, file), 'utf8')
const { pages, agent, subPackages = [], lazyCodeLoading } = JSON.parse(read('app.json'))
assert.equal(pages[0], 'pages/home/index')
for (const page of pages) {
  for (const ext of ['js', 'wxml']) assert(read(page + '.' + ext).length, page)
}
const packages = subPackages.filter((pkg) => pkg.root.replace(/\/$/, '') === 'skills')
assert(!read('app.js').includes('process.env.TARO_APP_WECHAT_AI'))
if (process.env.TARO_APP_WECHAT_AI === '0') {
  assert(!agent?.skills && !packages.length && !existsSync(join(dir, 'skills')), '技能未完全关闭')
} else {
  assert.equal(lazyCodeLoading, 'requiredComponents')
  assert.equal(packages.length, 1)
  assert.equal(packages[0].independent, true)
  assert.deepEqual(packages[0].pages, [])
  const root = 'skills/notice'
  assert.equal(agent.skills.length, 1)
  assert.equal(agent.skills[0].name, 'notice')
  assert.equal(agent.skills[0].path, root)
  const skill = (file) => read(join(root, file))
  assert(skill('SKILL.md').trim())
  const { apis } = JSON.parse(skill('mcp.json'))
  assert.equal(apis.length, 1)
  assert.equal(apis[0].name, 'draftNotice')
  assert.deepEqual(apis[0]._meta, { ui: { pagePath: '/pages/review/index' } })
  assert(pages.includes(apis[0]._meta.ui.pagePath.slice(1)))
  assert.deepEqual(apis[0].outputSchema.properties, { notice: apis[0].inputSchema.properties.notice })
  assert(skill('index.js').includes("createSkill('skills/notice')"))
  assert(skill('index.js').includes("registerAPI('draftNotice', draftNotice)"))
  assert(skill('apis/draftNotice.js').includes("query: 'mode=wechatAI'"))
  for (const file of readdirSync(join(dir, 'skills'), { recursive: true })) {
    if (!file.endsWith('.js')) continue
    const code = read(join('skills', file))
    const imports = code.match(/\brequire\s*\([^)]*\)/g) ?? []
    assert.deepEqual(imports, file === 'notice/index.js' ? ["require('./apis/draftNotice')"] : [], file)
    assert(!/\bimport\b|@orange|@tarojs|wx\.(?:cloud|request|login)/.test(code), file)
  }
}
for (const file of readdirSync(dir, { recursive: true })) {
  if (file.endsWith('.js'))
    assert(!/process\.env\.TARO_APP_MOCK|__MOCK__/.test(read(file)), '构建变量未替换 ' + file)
}
if (!mock) {
  assert(!pages.some((path) => path.startsWith('pages/dev/')))
  for (const file of readdirSync(dir, { recursive: true })) {
    if (!/\.(js|wxml|json|map|md)$/.test(file)) continue
    const content = read(file).replace(/\\u([0-9a-f]{4})/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    assert(
      !/wx-server-sdk|tencentcloud-sdk-nodejs|mpg123-decoder|TENCENTCLOUD_(SECRETID|SECRETKEY|SESSIONTOKEN)|ORANGE_WEATHER_KEY|AKID[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|evidenceAgeDays|decision-cases\.json/.test(
        content
      ),
      '服务端代码或敏感配置进入客户端 ' + file
    )
    assert(
      !/mock-owner|mock-grandma|help-mom|help-gran|模拟收卡|模拟打开卡片|模拟邀请|模拟添加到日历|模拟授权一次|换成受邀家人打开|确认并模拟分享|demo-child-|three-pickup|no-autofeedback|@orange\/family-agent|2026-12-29|签好春游回执|学校东门|模拟断网|pages\/dev\/|example_trip_a/.test(
        content
      ),
      file
    )
  }
}
for (const page of [
  'home/index',
  'task/index',
  'review/index',
  'notice/index',
  'invite/index',
  'family/index',
  'class/index',
  'preview/index',
  'publications/index',
  'activity/index',
  'activity/preview',
  'activity/reply',
  'activity/mine',
  'activity/change',
  'activity/summary',
  'help/index'
]) {
  assert(pages.includes('pages/' + page), '缺少页面 ' + page)
}
for (const asset of ['orange.png', 'orange-list.png']) {
  assert(
    readFileSync(join(dir, 'assets', asset)).equals(readFileSync(join('apps/miniprogram/src/assets', asset))),
    '分享封面不符 ' + asset
  )
}
console.log(dir, pages.length, 'pages, skills:', agent?.skills.map((s) => s.name) ?? [])
// Taro 需要显式声明分享钩子，只有带主动分享按钮的页面启用。
for (const page of pages) {
  const share =
    !mock &&
    ['pages/preview/index', 'pages/family/index', 'pages/help/index', 'pages/activity/index'].includes(page)
  assert.equal(/\.enableShareAppMessage\s*=\s*(?:!0|true)/.test(read(page + '.js')), share, page)
}
