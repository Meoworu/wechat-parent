import { CommandError, selectFamily, type Membership, type Session } from '@orange/contracts'

const actors = {
  'mock-owner': { familyId: 'A', role: 'owner' },
  'mock-grandma': { familyId: 'A', role: 'member' },
  'mock-b-member': { familyId: 'B', role: 'member' },
  'mock-c': { familyId: 'C', role: 'owner' },
  'mock-b': { familyId: 'B', role: 'owner' },
  'help-admin': { familyId: 'D', role: 'owner' },
  'help-mom': { familyId: 'D', role: 'member' },
  'help-dad': { familyId: 'D', role: 'member' },
  'help-gran': { familyId: 'D', role: 'member' }
} as const
const start = '2026-12-29T09:00:00+08:00'
const memberships: Membership[] = Object.entries(actors).map(([actorId, info]) => ({
  actorId,
  ...info,
  state: 'active',
  membershipGeneration: 1,
  version: 1,
  updatedAt: new Date(start).toISOString()
}))

export class Runtime {
  randomBytes = async () => globalThis.crypto.getRandomValues(new Uint8Array(24))
  beforeCommand?: () => void
  templateAvailable = true
  calendarResult: import('../calendar').CalendarResult = 'success'
  subscriptionResult: 'accepted' | 'denied' | 'unknown' = 'accepted'
  private selectedGeneration?: number
  eveRain = false
  agentAvailable = true
  parseFault?: 'timeout' | 'cleanup'
  uploads = new Map<string, { state: string; attempts: number }>()
  cleanupRetries = 0
  memberships = memberships.map((m) => ({ ...m }))
  private identity: keyof typeof actors = 'mock-owner'
  private selected?: string
  private epoch = 0
  get actor() {
    return this.identity
  }
  set actor(value: keyof typeof actors) {
    this.epoch++
    this.identity = value
    this.selected = undefined
    this.selectedGeneration = undefined
  }
  online = true
  delay = 0
  nextWrite?: 'fail' | 'loseReply'
  private offset = Date.parse(start) - Date.now()

  setTime(ms: number) {
    this.offset = ms - Date.now()
  }
  now() {
    return new Date(Date.now() + this.offset)
  }
  today() {
    // 模拟家庭均使用上海时区，避开部分小程序运行时缺少 Intl 的问题。
    return new Date(this.now().getTime() + 8 * 3600000).toISOString().slice(0, 10)
  }
  advanceDay() {
    this.offset += 86400000
  }
  select(familyId: string) {
    this.selectedGeneration = selectFamily(this.actor, familyId, this.memberships).membershipGeneration
    this.selected = familyId
    this.epoch++
    return this.session()
  }
  reopen() {
    if (
      this.selected &&
      !this.memberships.some(
        (m) =>
          m.familyId === this.selected &&
          m.actorId === this.actor &&
          m.membershipGeneration === this.selectedGeneration &&
          m.state === 'active'
      )
    ) {
      this.selected = undefined
      this.selectedGeneration = undefined
      this.epoch++
    }
    return this.session()
  }
  session(familyId: string = this.selected ?? actors[this.actor].familyId): Session {
    if (familyId !== (this.selected ?? actors[this.actor].familyId)) throw new CommandError('FORBIDDEN')
    const { role, membershipGeneration } = selectFamily(this.actor, familyId, this.memberships)
    if (this.selectedGeneration && this.selectedGeneration !== membershipGeneration)
      throw new CommandError('FORBIDDEN')
    const familyIds = this.memberships
      .filter((m) => m.actorId === this.actor && m.state === 'active')
      .map((m) => m.familyId)
    return { actorId: this.actor, familyId, membershipGeneration, role, familyIds, timezone: 'Asia/Shanghai' }
  }
  async run<T>(work: () => T, write = false, scope: 'family' | 'card' = 'family'): Promise<T> {
    const epoch = this.epoch
    // 收卡只需可信账号，离开原家庭不代表退出登录。目标家庭身份由交接服务复核。
    const generation = scope === 'family' ? this.session().membershipGeneration : undefined
    const fault = write && this.nextWrite
    if (write) this.nextWrite = undefined
    const delay = this.delay || (fault ? 350 : 0)
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    if (
      epoch !== this.epoch ||
      (generation !== undefined && generation !== this.session().membershipGeneration)
    )
      throw new CommandError('FORBIDDEN')
    if (!this.online || fault === 'fail') throw new CommandError('OFFLINE')
    this.beforeCommand?.()
    if (
      epoch !== this.epoch ||
      (generation !== undefined && this.session().membershipGeneration !== generation)
    )
      throw new CommandError('FORBIDDEN')
    const result = await work()
    if (fault === 'loseReply') throw new CommandError('CHECK_STATUS')
    return result
  }
}
