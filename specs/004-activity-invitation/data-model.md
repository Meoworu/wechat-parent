# 004 数据模型与一致性

[活动接口](contracts/activity.md) · [领取与更正](contracts/checklist.md) · [005 共用模型](../005-chat-to-cards/data-model.md)。下列是拟增量，均在现有 orange_schedule 内由云函数访问。表中组合键由服务端 key(kind, ...parts) 生成，写入后校验完整归属。首次创建用唯一插入，禁止用覆盖写裁决竞争。版本为非负安全整数，代次从 1 起。毫秒时间戳由服务端产生，日历导出转换为秒。

[任务清单](tasks.md) 中的字段路径按表中实体、对象及数组元素逐层定位。例如 Activity.publicFields.time 为公开集合时间，Activity.counts.confirmed 为有效份数，Activity.total 是计算结果。SnapshotMap.lines.role 与 CopyMap.lines.role 均指单行角色。Row.homeSchedule 沿用家庭任务内的私人时间。

## 1. 活动及本人回复

| 记录与唯一键 | 字段 | 约束与关系 |
| --- | --- | --- |
| ActivityPreview / previewRef 摘要 | actorId、familyId、membershipGeneration、creationKey、taskId、taskVersions、publicFields、version、due | 本人已核对草案，24 小时过期。退出不发布。创建键由组织者和原一级 taskId 确定，005 的稳定卡键经来源绑定到该任务 |
| ActivityBinding / creationKey | activityId、initialDigest、publishedAt | 同一组织安排只创建一次。新活动用新的安排，重发沿用原引用，禁止靠标题猜测 |
| Activity / activityId | ownerId、organizerTarget、organizerTaskId、refDigest、publicFields、meetingAt、version、arrangementRevision、statsRevision、nextOrdinal、counts、cancelledAt?、updatedAt | 初始版本均为 1。组织资格独立于家庭资格。organizerTarget 和任务键仅供内部定位。统计字段仅由活动事务维护 |
| Invitation / ref 摘要 | activityId、purpose=activity | 仅发布后生效。复用来源的服务端 reference 机制按专用用途和发布者秘密重建不透明引用。旧卡打开同一最新详情，不以 ref 授予管理权 |
| Response / activityId + actorId | alias、ordinal、choice、adults、children、responseVersion、confirmedRevision、confirmedMeeting、linkEpoch、updatedAt | 第一次回复发活动内唯一序号，改答保持序号。confirmedMeeting 只留最近一次确认的日期、时间和地点，供反复改期时对照。拒绝清空人数与旧集合值。浏览无行 |
| ActivityReview / reviewRef 摘要 | ownerId、activityId、action、baseVersion、statsRevision、proposal、organizerAccess、taskVersions?、due | 限本人 10 分钟，核对改期、改地点、说明或取消。接收方更新采用单独的目标核对分支，绑定 actorId、targetKey、targetVersion、membershipGeneration（家庭）、arrangementRevision、taskVersions 及差异摘要 digest，不能与发起人核对引用互用。可写组织安排时另绑定原家庭和代次。未授权时不存家庭差异 |
| ActivityReceipt / actorId + operationId | action、payloadDigest、activityId?、targetKey?、generation?、resultKey、committedVersion、due | 24 小时。与动作同事务，重放按当前资格重新投影。涉及家庭时绑定目标和代次，绝不缓存名单或原请求 |

**输入**　ActivityPreview.publicFields 与 Activity.publicFields 共用以下逐字段约束。publicFields 仅含 title、date、time、place、hostAlias、description?。标题、地点、称呼去空非空。沿用 calendarDay 和严格 HH:mm，按上海时区换算未来集合时间。候选冲突禁止发布。对外文本做隐私检查，称呼由本人另填，不从家庭取值。活动称呼建议与清单共用 1–16 字，清单允许留空。人数及加总均须为安全整数，参加 adults ≥ 1、children ≥ 0，拒绝固定 0、0。

**状态与计数**

- 未发布 → 开放。已取消优先，否则 now ≥ meetingAt 为截止。开放才可发布变更、取消、报名或改答。截止不依赖定时器，禁止向后改时间重新开放。取消不可逆，冻结历史回复与最后报名汇总供发起人核查，公开有效人数为空。
- 当前参加 = yes 且 confirmedRevision 等于 arrangementRevision。落后的 yes 属于待重新确认，no 始终属于拒绝。counts 分 confirmed、adults、children、pending、declined，total 取 adults + children。每次改答先减旧分类及人数再加新值。仅人数变更不解除关联，转 no 时递增 linkEpoch，旧关联永久失效。
- 标题、说明仅推进编辑 version。日期、时间或地点变化另推进 arrangementRevision，pending 增加原 confirmed，confirmed、adults、children 清零，declined 保留。再次改回同一时间仍需确认。回复、关联或影响展示的变更推进 statsRevision。不同用户回复互不抢占编辑版本。

## 2. 日程、关联和权限代次

| 记录与唯一键 | 字段 | 用途 |
| --- | --- | --- |
| ScheduleTarget / activityId + targetKind + targetId | role=organizer/receiver、taskId 或 personalId、adoptedRevision、adoptedVersion、acceptedFacts、targetVersion | 组织家庭绑定原任务。家庭目标用 familyId，个人目标强制取当前 actorId。只保存核对过的标题、集合时间、地点和说明 |
| ParticipationLink / targetKey + actorId | activityId、targetKind、targetId、membershipGeneration?、linkEpoch、linkVersion、state、updatedAt | 按成员单独加入或解除。家庭关联须在加入时代次仍 active。解除递增 linkVersion，再加必用新版本，避免旧操作解除新关联 |
| PersonalEntry / personalId | actorId、targetKey、version、私人备注、done、doneVersion | 仅本人为负责人，在「我的活动」的个人日程查看。与家庭成员、分工和家庭 Agent 隔离 |
| 家庭 Row 与关联旁表 / taskId | 既有 Task、targetKey、公开基线、家庭覆盖值、私人备注 | 复用一级任务与子项。新接收安排可用专用来源及 ready 副本满足 taskSchema 的 sourceFacts 约束，禁止拿外部 ref 作 copyId。既有独立任务用旁表保留集合事实，不伪造来源。homeSchedule 单独保留 |
| ActivityReminder / 既有任务提醒键或个人专用键 | 绑定 activityId、arrangementRevision、targetKey、linkVersion、linkEpoch、actorId、taskVersion、assignmentVersion、membershipGeneration（家庭）、授权 generation、状态 state | 家庭扩展现有 Job，个人另用严格分支和独立接收人查找。成功导出日历只在本人设备按账号和日程存导出版本，变更时也向未保留标记者提示“如已添加，请自行修改” |

**有效关联**　要求 link 为 active，回复仍为 yes 且 linkEpoch 相等，家庭目标再验成员仍在原代次。改期导致的 pending 仍计关联。加入标记按本人是否有有效的家庭关联计算，个人日程不产生标记。接收家庭数取有效家庭目标的集合大小，剔除组织家庭。组织者单纯保存无关联，明确报名后加到原家庭复用原条目，不增加接收家庭数。

**日程状态**　优先级为活动已取消 → 接收目标无有效关联时不再参加 → adoptedRevision 落后时待更新 → 有效。前两种移出待办数并保留历史，待更新展示新旧事实，停旧提醒。组织安排独立于回复，不因本人拒绝而消失。重新报名不会自动恢复旧关联。最后一人退出后再加入复用旧条目，旧提醒和旧交接不复活。仅改标题或说明保留原提醒和确认状态，可提示同步。

**读取**　首页、详情、任务写入、分工建议、提醒与交接均复核关联状态。schedule.list 对有关联的家庭先计算活动、回复和资格变化摘要，再判断能否返回未变化。旧客户端无摘要时返回完整有权投影。返回家庭视图时清除回复者、对外称呼和同行信息。

## 3. 共用清单模型

| 记录 | 键及重要字段 | 生命周期 |
| --- | --- | --- |
| Publication | sourceId + sourceRevision，publicationId、authorId、homeFamilyId、generation、snapshotId、activatedAt、feedbackMode、disclosureVersion?、claimCount | 同一激活版只一条。publicList 不增字段。legacy 无反馈 |
| SnapshotMap | snapshotId，sourceId、revision、lines[stableLineKey, role, groupKey, publicFact] | 仅云端，公开前过滤。按 group / check 区分父项和子项，同一源行可承担两种角色 |
| ClaimIntent | copyId，firstSnapshotId、actorId、generation、disclosureVersion、alias?、operationId | 新反馈型首次创建时冻结。ready 后原子清除。已失权时清除旧称呼和授权，接续须重新告知 |
| FamilyCopy 与 CopyMap | FamilyCopy 按 copyKey(familyId,sourceId) 唯一，state 记录创建进度。CopyMap 按 copyId 关联，firstSnapshotId?、appliedSnapshotId?、appliedRevision、mapVersion、lines[stableLineKey, role, taskId, checkItemId?, baseline, decision] | creating → ready。自用可无快照。first 永不改，applied 只前进。保留手动覆盖与已停止行，禁止重用删除键 |
| FirstClaim | sourceId + 接收 familyId，firstSnapshotId、publicationId、alias?、ordinal、claimedAt | 仅合格 ready 事务写入一次。无需永久保存领取者账号。每版序号由 Publication 同一事务递增，不能用页长推算 |
| ChangeReview | reviewRef 摘要，actorId、familyId、generation、copyId、目标快照 targetSnapshotId、基线 baseline、mapVersion、任务版本向量 taskVersions、差异摘要 digest、due | 10 分钟。提交时按键重算，成功消费。重放先核对当前权限、业务版本和回执 |

## 4. 事务、索引与清理

1. 活动相关写统一采用活动 → 可选目标家庭 → 其余已知业务键的顺序。首发以唯一绑定插入裁决，竞争失败回滚后读胜出绑定。已有活动采取行写锁或原子版本竞争，锁后复核当前状态、截止、资格和预期版本，冲突退出整个事务后重试。抽出家庭事务内的 access、回执和 bump 共用逻辑，禁止嵌套 ctx.write。移除成员仅在家庭事务推进资格代次与失效标志，禁止反向锁多场活动。
2. 新增按 kind 和以下字段的索引。本人活动按 ownerId 或 actorId + updatedAt + 唯一键，名单按 activityId + ordinal，家庭关联按 activityId + targetKind + targetId + 唯一键及 targetKey + actorId，发布按 authorId + homeFamilyId + generation + activatedAt + 唯一键，领取按 publicationId + ordinal。先在独立环境验证索引与实际查询。每页 20，游标绑定本人、查询范围及版本，翻页有变从首屏重取。
3. 发起人汇总在事务外按活动分页取完整家庭关联候选，按已知键分批读相应回复、成员和代次。前后读取活动统计版本，复核各有关家庭 viewRevision，版本一致才输出。形成不含家庭标识的统计版本令牌供名单翻页和刷新。成员移除即使不改活动版本也会改变令牌。并发变化有限次重读，超时或漏页返回未知。单个家庭求有效关联可按 Home.members 逐个确定性取键，无需事务内条件查询。
4. 所有到期预览、核对与回执按 kind、state、due 扫描，删除前重验，失败下轮重试。失效关联可清理载荷但保留防重代次。公开快照、报名、首次领取和日程按业务记录保留，取消保留核查所需历史。删除本地对话不删除业务，退出页面清空名单、同行选择和会话数据。日志只记命令、耗时、错误码和匿名计数，禁止令牌、原文、称呼、成员和家庭标识。
