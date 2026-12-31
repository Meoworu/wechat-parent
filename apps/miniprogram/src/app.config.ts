export default defineAppConfig({
  pages: [
    'pages/home/index',
    'pages/task/index',
    'pages/notice/index',
    'pages/review/index',
    'pages/preview/index',
    'pages/publications/index',
    'pages/activity/index',
    'pages/activity/mine',
    'pages/activity/preview',
    'pages/activity/reply',
    'pages/activity/summary',
    'pages/activity/change',
    'pages/class/index',
    'pages/invite/index',
    'pages/help/index',
    'pages/family/index',
    'pages/family/policy',
    'pages/family/memory',
    ...(process.env.TARO_APP_MOCK === '1' ? ['pages/dev/index'] : [])
  ],
  ...(process.env.TARO_ENV === 'weapp' && process.env.TARO_APP_WECHAT_AI !== '0'
    ? {
        lazyCodeLoading: 'requiredComponents' as const,
        subPackages: [{ root: 'skills', name: 'skills', independent: true, pages: [] }],
        agent: {
          skills: [
            {
              name: 'notice',
              path: 'skills/notice',
              description:
                '小橘子从家长主动提供的一项活动通知及更正中整理集合、截止和准备事项，供家长点卡核对。'
            }
          ]
        }
      }
    : {}),
  window: {
    navigationStyle: 'custom',
    navigationBarTextStyle: 'black',
    navigationBarTitleText: '可爱小日程',
    navigationBarBackgroundColor: '#FFFAF2',
    backgroundColor: '#FFFAF2'
  }
})
