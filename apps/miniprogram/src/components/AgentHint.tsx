import { Avatar } from './Avatar'
import { useState } from 'react'
import { View } from '@tarojs/components'
import type { Fact, ClaimPlan, PreviewDecision } from '@orange/contracts'
import { describeRange, factDraft, usePreview } from '../services/agent'

export function AgentHint({ value, choose }: { value: PreviewDecision; choose?: (id: string) => void }) {
  const [why, show] = useState(false)
  const { plannedCaregiverId: id, label, reason, scope } = value
  if (!id || !label)
    return (
      <View className="hint">
        {reason === 'UNAVAILABLE'
          ? '该时段不合适，请另选家人'
          : reason === 'NEEDS_REVIEW'
            ? '待安排 · 请核对孩子和时间，或直接选人'
            : '待安排 · 可以自己选人'}
      </View>
    )
  const member = (
    <>
      <Avatar name={label} value={value.avatar} size="tiny" />
      {label}
    </>
  )
  const text =
    reason === 'EXPLICIT_POLICY' ? (
      <>按我家设置，优先{member}</>
    ) : reason === 'RECENT_THREE' ? (
      <>最近 3 次都由{member}负责</>
    ) : (
      <>上次选了{member}</>
    )
  return (
    <View className="agent-hint">
      <View className="line-actions">
        <View
          className={choose ? 'link choice' : 'link'}
          aria-role={choose ? 'button' : undefined}
          onClick={() => choose?.(id)}
        >
          <View>小橘子 · {text}</View>
        </View>
        <View className="link info-link" aria-role="button" onClick={() => show(!why)}>
          {why ? '收起' : '为什么'}
        </View>
      </View>
      {why && scope && (
        <View className="hint">
          {describeRange(scope)} ·{' '}
          {reason === 'EXPLICIT_POLICY'
            ? '家长指定的优先人选'
            : '来自近 30 天的同类安排，已确认 ' + value.confirmedCount + ' 次'}
          。{value.requiresHandoverConfirmation ? '接送还要确认接手。' : ''}
        </View>
      )}
    </View>
  )
}

// 仅核对页的本家区域引用。分享预览与班级卡不挂载。
export function ReviewHint({ familyId, row, plan }: { familyId: string; row: Fact; plan?: ClaimPlan }) {
  const draft = factDraft(row)
  const value = usePreview(familyId, {
    ...draft,
    childId: plan?.childId,
    homeSchedule: plan?.homeSchedule ?? draft.homeSchedule
  })
  if (!value?.label) return null
  return (
    <View className="hint">
      仅我家 · {row.title}
      <AgentHint value={value} />
      {value.decision === 'propose'
        ? '加入后仍需本人或线下确认'
        : value.decision === 'assign'
          ? '加入时按授权填写'
          : '加入后可在详情选用'}
    </View>
  )
}
