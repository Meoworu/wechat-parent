import { CommandError, type ClaimInfo } from '@orange/contracts'
export const claimNotice = '发布人会看到你的本次称呼和已领取状态。留空只显示序号。'
export function feedback(info: ClaimInfo, alias: string) {
  if (info.feedbackMode === 'legacy' || !['creating', 'new'].includes(info.state)) return {}
  if (info.disclosureVersion !== 1 || alias.trim().length > 16) throw new CommandError('REVIEW_REQUIRED')
  return { disclosureVersion: info.disclosureVersion, alias: alias.trim() || undefined }
}
export function activePage() {
  let seq = 0
  return {
    start() {
      const id = ++seq
      return () => id === seq
    },
    clear() {
      seq++
    }
  }
}
