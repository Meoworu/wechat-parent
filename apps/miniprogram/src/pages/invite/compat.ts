import type { Bus, IntroPreview, InviteSummary } from '@orange/contracts'

const unsupported = (error: unknown) =>
  ['UNAVAILABLE', 'INVALID_INPUT'].includes((error as { code?: string })?.code ?? '')

// 旧服务没有个性化预览，只能按指定家人的原流程生成通用文案。
export async function previewInvitation(
  bus: Bus,
  familyId: string,
  caregiverId?: string
): Promise<IntroPreview> {
  try {
    return await bus.call('invite.previewIntro', { familyId })
  } catch (e) {
    if (!caregiverId || !unsupported(e)) throw e
    return { defaultHeadline: '一起照顾孩子', defaultNote: '小橘子家庭日程' }
  }
}

export type Pending = Pick<InviteSummary, 'inviteId' | 'version'> & Partial<Pick<InviteSummary, 'expiresAt'>>
export async function pendingInvite(
  bus: Bus,
  familyId: string,
  inviteId: string,
  caregiverId?: string
): Promise<Pending | undefined> {
  try {
    const { items } = await bus.call('invite.manage', { familyId, inviteId })
    return items.find(
      (i) =>
        i.inviteId === inviteId &&
        i.state === 'pending' &&
        (caregiverId ? i.mode === 'targeted' && i.caregiverId === caregiverId : i.mode === 'general')
    )
  } catch (e) {
    if (!caregiverId || !unsupported(e)) throw e
    const roster = await bus.call('family.roster', { familyId })
    const person = roster.caregivers.find((c) => c.caregiverId === caregiverId && !c.memberRef)
    return person?.invite?.inviteId === inviteId ? person.invite : undefined
  }
}
