import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'

const mode = process.argv[2]
assert(['cloud', 'mock'].includes(mode), '请选择 cloud 或 mock')
const file = 'project.config.json'
const raw = readFileSync(file, 'utf8')
const config = JSON.parse(raw)
assert.equal(config.appid, 'wx48d26c4c06bdfdbe')
const root = 'apps/miniprogram/' + (mode === 'cloud' ? 'dist/' : 'dist-mock/')
assert(existsSync(root + 'app.json'), '请先构建对应小程序')
const next = raw.replace(
  /("(?:srcMiniprogramRoot|miniprogramRoot)"\s*:\s*")apps\/miniprogram\/dist(?:-mock)?\//g,
  '$1' + root
)
for (const field of ['miniprogramRoot', 'srcMiniprogramRoot']) assert.equal(JSON.parse(next)[field], root)
if (raw !== next) writeFileSync(file, next)
console.log('微信开发者工具请重新打开项目根目录，当前目录为 ' + root)
