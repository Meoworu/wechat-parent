import { build } from 'esbuild'
import { writeFileSync } from 'node:fs'
import { basename } from 'node:path'
const name = basename(process.cwd())
const dependencies = { 'wx-server-sdk': '5.0.1-beta.2' }
if (name === 'parse-notice') {
  dependencies['@cloudbase/node-sdk'] = '4.3.0'
  dependencies['tencentcloud-sdk-nodejs-asr']='4.1.365'
  dependencies['mpg123-decoder']='1.0.3'
}
await build({
  entryPoints: ['index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node20',
  external: Object.keys(dependencies),
  outfile: 'dist/index.js'
})
writeFileSync(
  'dist/package.json',
  JSON.stringify(
    { name: 'orange-' + name, version: '1.0.0', private: true, main: 'index.js', dependencies },
    null,
    2
  )
)
if (name === 'maintenance')
  writeFileSync('dist/config.json', JSON.stringify({ permissions: { openapi: ['subscribeMessage.send'] } }))
