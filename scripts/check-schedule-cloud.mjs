// 在已打开独立云包的微信模拟器中核对读权限，不输出身份、任务和引用。
// session.open 会按产品约定为首次打开的测试账号初始化个人家庭。
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const project = JSON.parse(readFileSync('project.config.json', 'utf8'))
const { envId } = JSON.parse(readFileSync('cloudbaserc.json', 'utf8'))
assert.equal(project.appid, 'wx48d26c4c06bdfdbe')
assert.equal(project.miniprogramRoot, 'apps/miniprogram/dist/')
assert.equal(envId, 'payable-kingfisher-d3c47f7499227')
const port = Number(process.env.WECHAT_AUTO_PORT ?? 9438)
const api = require('miniprogram-automator')
const mp = await api.connect({ wsEndpoint: 'ws://127.0.0.1:' + port })
try {
  const ready = await mp.evaluate(
    (appid, env) => {
      const app = getApp()
      if (wx.getAccountInfoSync().miniProgram.appId !== appid || !wx.cloud) return false
      app.scheduleCheck = undefined
      const call = async (action, input, scope) => {
        const reply = await wx.cloud.callFunction({
          name: 'orangeFamily',
          config: { env },
          data: { action, input, scope }
        })
        return reply.result
      }
      ;(async () => {
        const { familyId, actorId, membershipGeneration } = (await call('session.open', {})).data
        const scope = { familyId, actorId, membershipGeneration }
        const first = (await call('schedule.list', { familyId }, scope)).data
        const second = await call(
          'schedule.list',
          { familyId, knownRevision: first.viewRevision, knownScope: first.scope },
          scope
        )
        const fake = await call('schedule.list', { familyId: 'not-my-home' }, scope)
        const stale = await call(
          'family.roster',
          { familyId },
          { ...scope, membershipGeneration: membershipGeneration + 1 }
        )
        const forged = await call('session.open', { actorId: 'fake' })
        const denied = await wx.cloud
          .database({ env })
          .collection('orange_schedule')
          .limit(1)
          .get()
          .then(
            () => false,
            (e) => /permission|denied|权限|502003|502012/i.test(String(e.errMsg || e.message))
          )
        app.scheduleCheck = {
          session: first.scope.familyId === familyId,
          revision: second.ok && (!second.data.groups || second.data.viewRevision > first.viewRevision),
          isolation:
            fake.code === 'FORBIDDEN' && stale.code === 'FORBIDDEN' && forged.code === 'INVALID_INPUT',
          privateDatabase: denied
        }
      })().catch(() => {
        app.scheduleCheck = { connected: false }
      })
      return true
    },
    project.appid,
    envId
  )
  assert(ready, '请先打开独立云包首页')
  let result
  for (let i = 0; i < 60 && !result; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500))
    result = await mp.evaluate(() => getApp().scheduleCheck || null)
  }
  assert(result, '云端检查超时')
  console.log(result)
  assert(Object.values(result).every(Boolean))
} finally {
  await mp
    .evaluate(() => {
      delete getApp().scheduleCheck
      return true
    })
    .catch(() => {})
  mp.disconnect()
}
