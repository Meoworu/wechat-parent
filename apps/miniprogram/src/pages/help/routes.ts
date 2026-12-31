export const helpRoute = '/pages/help/index'
// 收卡和办理共用同一随机入口，是否展示详情由 help.open 的本人操作决定。
export function helpPath(ref: string) {
  if (!/^[0-9a-f]{48}$/.test(ref)) throw Error('无效卡片')
  return helpRoute + '?ref=' + ref
}
export const familyPath = (mode: 'preview' | 'review', familyId: string, taskId: string) =>
  helpRoute +
  '?mode=' +
  mode +
  '&family=' +
  encodeURIComponent(familyId) +
  '&id=' +
  encodeURIComponent(taskId)
export const originalTask = (taskId: string) => '/pages/task/index?id=' + encodeURIComponent(taskId)
