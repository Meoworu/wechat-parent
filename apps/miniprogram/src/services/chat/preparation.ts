import type { PreparationDraft } from '@orange/contracts'

// 只复用同一孩子的手改和排除项。暂时消失的动作仍保留决定，避免更正后再出现。
export function mergePreparation(old: PreparationDraft | undefined, next: PreparationDraft) {
  if (!old || old.childId !== next.childId) return next
  if (next.revision < old.revision) return old
  const pinned = old.decisions.filter((d) => d.state !== 'kept')
  const decisions = next.decisions.map((d) => pinned.find((x) => x.actionKey === d.actionKey) ?? d)
  for (const d of pinned) if (!decisions.some((x) => x.actionKey === d.actionKey)) decisions.push(d)
  return { ...next, decisions }
}
