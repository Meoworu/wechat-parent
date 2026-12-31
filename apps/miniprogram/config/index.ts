import { defineConfig } from '@tarojs/cli'
import { resolve } from 'node:path'

const mock = process.env.TARO_APP_MOCK === '1'
const web = process.env.TARO_ENV === 'h5'
const chat = process.env.TARO_APP_CHAT !== '0'
const wechatAI = !web && process.env.TARO_APP_WECHAT_AI !== '0'

export default defineConfig<'vite'>({
  projectName: 'wechat-parent',
  designWidth: 375,
  deviceRatio: { 375: 2 },
  sourceRoot: 'src',
  outputRoot: web ? 'dist-h5' : mock ? 'dist-mock' : 'dist',
  defineConstants: { __CHAT__: JSON.stringify(chat), __MOCK__:JSON.stringify(mock), __WECHAT_AI__: JSON.stringify(wechatAI) },
  copy: {
    options: {},
    patterns: wechatAI ? [
      { from: 'src/skills/notice', to: (mock ? 'dist-mock' : 'dist') + '/skills/notice' }
    ] : []
  },
  framework: 'react',
  compiler: { type: 'vite', vitePlugins: [{
    // Taro 4.3 模板默认省略微信无障碍属性，绑定运行时已有的 camelCase 字段。
    name: 'wechat-templates', enforce: 'post',
    generateBundle(_, assets) {
      const template = assets['base.wxml']
      if (template?.type !== 'asset') return
      template.source = String(template.source)
        .replace(/<(checkbox|button) /g, '<$1 aria-label="{{i.ariaLabel}}" ')
        .replace(/<image /g, '<image aria-hidden="{{i.ariaHidden}}" ')
        .replace(/<view /g, '<view aria-role="{{i.ariaRole}}" aria-label="{{i.ariaLabel}}" ')
      // 微信先渲染原生模板。首批 Taro 节点到达前，React 还无法显示加载状态。
      const notice = assets['pages/notice/index.wxml']
      if (chat && notice?.type === 'asset' && String(template.source).includes('wx:for="{{root.cn}}"')) {
        notice.source += `
<view wx:if="{{!root.cn[0]}}" class="chat-loading">
  <image src="/assets/orange.png" mode="aspectFit" aria-hidden="true" />
  <view>小橘来啦</view>
</view>`
      }
    },
  } satisfies import('vite').Plugin] },
  alias: {
    '@adapter': resolve(__dirname, '../src/services', mock ? 'mock/index.ts' : 'cloud.ts')
  },
  mini: {
    postcss: { pxtransform: { enable: false } } },
  h5: { postcss: { pxtransform: { enable: false } }, router: { mode: 'hash' }, publicPath: '/' }
})
