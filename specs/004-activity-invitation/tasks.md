---
description: "004 · 活动邀请与多人协作 开发任务"
---

# Tasks: 004 · 活动邀请与多人协作

**输入**　[规格](spec.md) · [方案](plan.md) · [数据模型](data-model.md) · [调研](research.md) · [活动](contracts/activity.md) · [领取与更正](contracts/checklist.md) · [样例](contracts/cases.json) · [验收](quickstart.md)

**当前进度**　62/67，其中 18 项可在同组并行。按[开发总表](../implementation-order.md)跨清单执行，旧轮次独立计数。

路径从仓库根目录起算，缺少的文件在对应任务中创建。编号为本清单局部编号。先写回归并确认能暴露缺失行为，再实现并重跑。同阶段只有连续的 [P] 组可在前置满足后并行。每项以该行的交付及验证为准，仅实际完成后勾选。独立测试云、真机、多账号和试用受阻时保留未勾，继续无依赖工作。

004 管理活动、收卡、首领与更正。创建卡和查询展示复用 [005](../005-chat-to-cards/tasks.md)，变更服务复用 [002](../002-family-agent/tasks.md)，临时授权复用 [003](../003-share-task/tasks.md)。按优先级列故事，先完成 US6 后可直接做 US5，再接活动链。

## Phase 1: Setup · 环境准备

**目的**　复用现有工程、身份和独立环境，准备分角色、分版本的样例。

- [X] T001 [P] 将活动单测及 activity-*.test.ts 加入默认收集，核对与 005 和旧集成套件的匹配范围，记录回归基线（`vitest.config.mts`、`package.json`）。
- [X] T002 [P] 从 contracts/cases.json 构造固定时钟、账号、目标、同名回复、旧快照和部分构建副本，区分模拟身份与真实账号（`tests/activity-invitation/fixtures.ts`）。

## Phase 2: Foundational · 共用基础

**目的**　提供服务端事务、可信身份和索引读取。所有后续命令注册 schema 与 handler，模拟和真实处理器同契约。

- [X] T003 [P] 先覆盖伪造身份、跨用途引用、冒用组织者、换家、同名及移除后重入。无家庭资料的持卡人只获得应有视图（`tests/integration/activity-authority.test.ts`）。
- [X] T004 [P] 先复现跨家庭并发、重复键、回执过期、同号改载荷、游标串用、取消与旧写并发（`tests/integration/activity-atomic.test.ts`）。
- [X] T005 抽取事务内验权与家庭版本更新，补活动优先的锁顺序、唯一插入冲突重读、索引分页及版本校验。事务内不做网络调用（`cloudfunctions/family/core/sdk.ts`、`cloudfunctions/family/core/cloudbase.ts`）。
- [X] T006 分流本人和家庭命令，建立活动专用回执与重放校验，注册严格输入和角色投影边界，重跑 T003–T004（`cloudfunctions/family/activity/receipt.ts`、`cloudfunctions/family/core/cloudbase.ts`）。依据 [data-model.md](data-model.md) `ActivityReceipt.actorId`、`ActivityReceipt.operationId`、`ActivityReceipt.action`、`ActivityReceipt.payloadDigest`、`ActivityReceipt.activityId`、`ActivityReceipt.targetKey`、`ActivityReceipt.generation`、`ActivityReceipt.resultKey`、`ActivityReceipt.committedVersion`、`ActivityReceipt.due`。
- [X] T007 接入统一命令适配、身份切换清空、未知结果核对和按能力停用机制，保留旧班级卡、家庭邀请和微信 AI 路由（`apps/miniprogram/src/services/activity/client.ts`、`apps/miniprogram/src/services/mock/schedule.ts`、`apps/miniprogram/src/services/cloud.ts`）。

## Phase 3: User Story 6 · 查看首次领取，保护家庭安排 (P1)

**目标**　支持只发布、主动转发和按版查看首次领取。　FR-015、FR-016、FR-021、FR-022 · SC-005、SC-007

**独立验收**　同一版转发两群，A 家两人并发、B 家经转发领取，只记两家。旧卡、浏览、失败和自用无记录，转发者看不到名单。

### 回归先行

- [X] T008 [P] [US6] 先复现并发激活、同家跨版竞争、分批重放、途中失权、旧卡补录、同名和空称呼、接收者能查本家领取状态但不能查名单、发布者不能读取接收家庭副本（`tests/integration/activity-claims.test.ts`）。
- [X] T009 [P] [US6] 先覆盖领取前告知、旧客户端缺告知、新旧入口隔离、无权时丢弃异步页及更正不改变首领版本（`tests/activity-invitation/disclosure.test.ts`）。

### 实现与验证

- [X] T010 [US6] 扩展 class.preview、activate、claimInfo、publications、claims 和 checklist.claim 的严格输入与白名单投影，兼容旧公开快照（`packages/contracts/src/lists.ts`、`packages/contracts/src/index.ts`）。依据 [data-model.md](data-model.md) `Publication.sourceId`、`Publication.sourceRevision`、`Publication.publicationId`、`Publication.authorId`、`Publication.snapshotId`、`Publication.activatedAt`、`Publication.feedbackMode`、`Publication.disclosureVersion`、`Publication.claimCount`、`Publication.homeFamilyId`、`Publication.generation`。
- [X] T011 [US6] 在投影前记录稳定行与角色，排除私人事实，原子绑定同版唯一激活引用。取消只关本次预览，旧版不追溯（`cloudfunctions/family/sources/commands.ts`、`cloudfunctions/family/sources/publication.ts`）。依据 [data-model.md](data-model.md) `SnapshotMap.snapshotId`、`SnapshotMap.sourceId`、`SnapshotMap.revision`、`SnapshotMap.lines`、`SnapshotMap.lines.stableLineKey`、`SnapshotMap.lines.role`、`SnapshotMap.lines.groupKey`、`SnapshotMap.lines.publicFact`。
- [X] T012 [US6] 首次创建冻结告知和领取者，按原游标续建，换人须先处理旧代次失效。清理前保留对应行和首次基线，自用与旧半成品兼容（`cloudfunctions/family/copies/claim.ts`、`cloudfunctions/family/copies/materialize.ts`）。依据 [data-model.md](data-model.md) `ClaimIntent.copyId`、`ClaimIntent.firstSnapshotId`、`ClaimIntent.actorId`、`ClaimIntent.generation`、`ClaimIntent.disclosureVersion`、`ClaimIntent.alias`、`ClaimIntent.operationId`、`FamilyCopy.familyId`、`FamilyCopy.sourceId`、`FamilyCopy.state`、`CopyMap.copyId`、`CopyMap.firstSnapshotId`、`CopyMap.appliedSnapshotId`、`CopyMap.appliedRevision`、`CopyMap.mapVersion`、`CopyMap.lines`。
- [X] T013 [US6] 仅合格 ready 事务原子分配序号、写首次领取与发布计数，唯一冲突回滚重读。重领、旧副本、发布人自用不增加记录（`cloudfunctions/family/copies/feedback.ts`、`cloudfunctions/family/copies/materialize.ts`）。依据 [data-model.md](data-model.md) `FirstClaim.sourceId`、`FirstClaim.familyId`、`FirstClaim.firstSnapshotId`、`FirstClaim.publicationId`、`FirstClaim.alias`、`FirstClaim.ordinal`、`FirstClaim.claimedAt`。
- [X] T014 [US6] 注册 class.claimInfo，按持卡人的当前家庭、成员代次和激活快照返回本家状态。另注册 class.publications 与 class.claims，仅原作者同家同代次且来源匹配可查，分页返回该版名单与来源合计，禁止返回家庭身份、浏览及是否更新（`cloudfunctions/family/sources/publication.ts`、`cloudfunctions/family/core/cloudbase.ts`）。
- [X] T015 [US6] 同步模拟命令、冻结批次和同号续建，已领只查看，丢包先查状态。未告知旧客户端提示重新核对（`apps/miniprogram/src/services/mock/source.ts`、`apps/miniprogram/src/services/mock/claim.ts`、`apps/miniprogram/src/services/claim.ts`）。
- [X] T016 [US6] 复用公开预览和主动分享，领取前允许填写本次称呼并说明反馈对象，打开旧卡沿用原行为，转发只带有效公开引用（`apps/miniprogram/src/pages/class/index.tsx`、`apps/miniprogram/src/pages/preview/index.tsx`、`apps/miniprogram/src/services/share.ts`）。
- [X] T017 [US6] 新增「我发布的任务」和「查看领取」分页，展示首领序号和称呼，提供 005 菜单及原卡可用的独立入口、删除会话后可回看，重跑 T008–T009（`apps/miniprogram/src/pages/publications/index.tsx`、`apps/miniprogram/src/app.config.ts`）。

## Phase 4: User Story 1 · 核对后主动发活动卡 (P1)

**目标**　复用组织安排，独立预览并发布一场可重发的活动。　FR-001、FR-002、FR-003、FR-004、FR-011、FR-017 · SC-001、SC-004、SC-007

**独立验收**　预置未保存和已有安排两张卡。保存失败不发布，退出预览仍有日程，取消微信转发后从我的活动找回，三个会话同场零报名。

### 回归先行

- [X] T018 [P] [US1] 先覆盖同卡不同设备发布、旧任务版本、未知结果、预览过期、跨用途引用和组织家庭失权（`tests/integration/activity-publish.test.ts`）。
- [X] T019 [P] [US1] 先验证私有字段和截图不入卡、缺时间地点不可发布、回到微信不推断送达、取消后重发同一活动（`tests/activity-invitation/share.test.ts`）。

### 实现与验证

- [X] T020 [US1] 定义活动预览、发布、打开、本人列表、状态命令和公开草案校验，检查未来集合时间、缺项、隐私和权属（`packages/contracts/src/invitation.ts`、`packages/contracts/src/index.ts`）。依据 [data-model.md](data-model.md) `ActivityPreview.previewRef`、`ActivityPreview.actorId`、`ActivityPreview.familyId`、`ActivityPreview.membershipGeneration`、`ActivityPreview.creationKey`、`ActivityPreview.taskId`、`ActivityPreview.taskVersions`、`ActivityPreview.publicFields`、`ActivityPreview.publicFields.title`、`ActivityPreview.publicFields.date`、`ActivityPreview.publicFields.time`、`ActivityPreview.publicFields.place`、`ActivityPreview.publicFields.hostAlias`、`ActivityPreview.publicFields.description`、`ActivityPreview.version`、`ActivityPreview.due`、`Activity.publicFields`、`Activity.publicFields.title`、`Activity.publicFields.date`、`Activity.publicFields.time`、`Activity.publicFields.place`、`Activity.publicFields.hostAlias`、`Activity.publicFields.description`、`Activity.meetingAt`。
- [X] T021 [US1] 绑定已核对的 ready 一级组织任务，创建私有预览，确认后同事务唯一发布并复用原组织日程，检查既有提醒与交接影响，不代报名（`cloudfunctions/family/activity/publish.ts`）。依据 [data-model.md](data-model.md) `ActivityBinding.creationKey`、`ActivityBinding.activityId`、`ActivityBinding.initialDigest`、`ActivityBinding.publishedAt`、`Activity.activityId`、`Activity.ownerId`、`Activity.organizerTarget`、`Activity.organizerTaskId`、`Activity.refDigest`、`Activity.version`、`Activity.arrangementRevision`、`Activity.statsRevision`、`Activity.nextOrdinal`、`Activity.counts`、`Activity.updatedAt`、`Invitation.ref`、`Invitation.activityId`、`Invitation.purpose`、`ScheduleTarget.role`。
- [X] T022 [US1] 注册 activity.preview、publish、open、mine、status，区分本人和持卡人，仅返回最新有权详情。查询发布和原家庭安排分别验权（`cloudfunctions/family/activity/read.ts`、`cloudfunctions/family/core/cloudbase.ts`）。
- [X] T023 [US1] 实现模拟发起、公开卡面和详情双预览、本人激活再分享。固定封面与活动专用路径，错误回退安全卡（`apps/miniprogram/src/services/mock/activity.ts`、`apps/miniprogram/src/services/share.ts`、`apps/miniprogram/src/pages/activity/preview.tsx`）。
- [X] T024 [US1] 接收卡详情、本人发起列表与继续邀请，接入 005 保存和手填入口。核对退出预览、两群重发，重跑 T018–T019（`apps/miniprogram/src/pages/activity/index.tsx`、`apps/miniprogram/src/pages/activity/mine.tsx`、`apps/miniprogram/src/app.config.ts`）。

## Phase 5: User Story 2 · 无需建家即可回复并查看人数 (P1)

**目标**　按账号保留唯一最新回复，发起人看有权名单。　FR-005、FR-006、FR-007、FR-008、FR-011、FR-016、FR-018、FR-020 · SC-002、SC-003、SC-004、SC-006

**独立验收**　预置开放徒步。小雨、小齐、小周依次改答后总人数从 4 到 3、2、3。拒绝可找回，浏览不留回复，旁观者没有名单。

### 回归先行

- [X] T025 [P] [US2] 先用 reply 序列覆盖两群同账号、同名、两端改答、先后丢回包、本人首次表态、非法人数与浏览无痕（`tests/integration/activity-reply.test.ts`）。
- [X] T026 [P] [US2] 先校验同行人数去重、临时增减、拒绝、本人和旁观者的可见字段、离页丢弃及分页授权（`tests/activity-invitation/audience.test.ts`）。

### 实现与验证

- [X] T027 [US2] 定义 activity.reply、summary 与本人回复投影，验证输入和唯一键，分配活动内同名序号，记录最新确认及拒绝失效代次（`packages/contracts/src/invitation.ts`、`cloudfunctions/family/activity/response.ts`）。依据 [data-model.md](data-model.md) `Response.activityId`、`Response.actorId`、`Response.alias`、`Response.ordinal`、`Response.choice`、`Response.adults`、`Response.children`、`Response.responseVersion`、`Response.confirmedRevision`、`Response.confirmedMeeting`、`Response.linkEpoch`、`Response.updatedAt`。
- [X] T028 [US2] 在活动锁内用旧贡献换新贡献并更新统计版，旧答复版本冲突返回最新选择，执行前复查截止和取消（`cloudfunctions/family/activity/counts.ts`、`cloudfunctions/family/activity/response.ts`）。依据 [data-model.md](data-model.md) `Activity.counts`、`Activity.counts.confirmed`、`Activity.counts.adults`、`Activity.counts.children`、`Activity.counts.pending`、`Activity.counts.declined`、`Activity.total`、`Activity.statsRevision`。
- [X] T029 [US2] 注册回复和发起人汇总，按组分页、令牌校验，mine 合并本人发起及回复含拒绝。组织者以外不返回完整统计（`cloudfunctions/family/activity/summary.ts`、`cloudfunctions/family/activity/read.ts`、`cloudfunctions/family/core/cloudbase.ts`）。
- [X] T030 [US2] 同步模拟回复与统计，前台单请求刷新、失败退避和回前台重取，切身份清空名单，失联显示未知（`apps/miniprogram/src/services/mock/activity.ts`、`apps/miniprogram/src/services/activity/poll.ts`）。
- [X] T031 [US2] 实现左右参加和拒绝操作、称呼告知、人数与同行选择，云端只收计数。没有家人名单可直接填，改答不代写日程（`apps/miniprogram/src/pages/activity/reply.tsx`、`apps/miniprogram/src/pages/activity/index.tsx`）。
- [X] T032 [US2] 接入三组统计、本人找回和改答、展开与分页、另发一场。逐步复算 reply，重跑 T025–T026（`apps/miniprogram/src/pages/activity/summary.tsx`、`apps/miniprogram/src/pages/activity/mine.tsx`）。

## Phase 6: User Story 3 · 改期重确认、取消与截止 (P1)

**目标**　按最新集合安排计算有效报名，保留私人组织安排。　FR-009、FR-010、FR-011、FR-016、FR-017、FR-020 · SC-003、SC-004、SC-005

**独立验收**　预置四人参加和一份拒绝。改说明仍四人，改时间后两份待确认，小雨重确认计三人。两次改址、取消、截止均拒绝旧页写入。

### 回归先行

- [X] T033 [P] [US3] 先覆盖改期与回复并发、改回原时间、组织者失权、过期核对、旧页面取消和到点竞争（`tests/integration/activity-change.test.ts`）。
- [X] T034 [P] [US3] 先覆盖说明变更、待确认老人数、原拒绝保留、旧卡新状态、已取消历史和截止按钮（`tests/activity-invitation/change-view.test.ts`）。

### 实现与验证

- [X] T035 [US3] 定义 activity.changePreview、confirmChange、cancel，核对组织者资格、安排差异、统计版本、交接和提醒影响，绑定一次核对（`packages/contracts/src/invitation.ts`、`cloudfunctions/family/activity/review.ts`）。依据 [data-model.md](data-model.md) `ActivityReview.reviewRef`、`ActivityReview.ownerId`、`ActivityReview.activityId`、`ActivityReview.action`、`ActivityReview.baseVersion`、`ActivityReview.statsRevision`、`ActivityReview.proposal`、`ActivityReview.organizerAccess`、`ActivityReview.taskVersions`、`ActivityReview.due`。
- [X] T036 [US3] 实现公开编辑、重要变更、取消冻结与服务端截止，区分编辑和安排版本，拒绝不重置，禁止旧版本重开（`cloudfunctions/family/activity/change.ts`、`cloudfunctions/family/activity/counts.ts`）。依据 [data-model.md](data-model.md) `Activity.version`、`Activity.arrangementRevision`、`Activity.statsRevision`、`Activity.cancelledAt`、`Activity.meetingAt`。
- [X] T037 [US3] 同事务同步有权组织安排的公开事实，保护本家时间、分工与进度。确已失权只允许重新预览公开变更，注册变更命令（`cloudfunctions/family/activity/organizer.ts`、`cloudfunctions/family/core/cloudbase.ts`）。
- [X] T038 [US3] 实现模拟及页面对照、重新确认、取消返回、历史和截止展示。重跑 T033–T034 及 change 的报名步骤，关联步骤留 US4（`apps/miniprogram/src/services/mock/activity.ts`、`apps/miniprogram/src/pages/activity/change.tsx`、`apps/miniprogram/src/pages/activity/index.tsx`）。

## Phase 7: User Story 5 · 待办直接领取，更正由各家核对 (P2)

**目标**　新旧公开快照独立，确认后原位更新本家未完成项。　FR-015、FR-016、FR-021、FR-022 · SC-005、SC-007

**独立验收**　A 和 B 先领 08:00，A 确认新版后仍保留分工与勾选，B 暂不更新，C 首领 07:50。老师只见 V1 两家、V2 一家。

### 回归先行

- [X] T039 [P] [US5] 先覆盖同版重开、旧版回退、跨家伪造、旧代次、并发确认、期间子项勾选及提醒与临时交接失效（`tests/integration/activity-revision.test.ts`）。
- [X] T040 [P] [US5] 先用 checklist 序列及重排、同名、删除、拆并组、私有建议和旧副本缺映射覆盖错误匹配（`tests/activity-invitation/alignment.test.ts`）。

### 实现与验证

- [X] T041 [US5] 与 002 T050 共用变更命令，增加公开快照分支，区分父项与子项。旧行只在同版可证明时恢复，否则要求明确对应（`packages/contracts/src/preparation.ts`、`cloudfunctions/family/copies/map.ts`）。依据 [data-model.md](data-model.md) `CopyMap.lines.stableLineKey`、`CopyMap.lines.role`、`CopyMap.lines.taskId`、`CopyMap.lines.checkItemId`、`CopyMap.lines.baseline`、`CopyMap.lines.decision`、`CopyMap.appliedRevision`、`CopyMap.mapVersion`。
- [X] T042 [US5] 沿用 002 T051 的差异逻辑实现 preparation.changePreview，对照旧公开、本家和新公开值，列出手改和失效影响，冻结受影响版本（`packages/family-agent/src/changes.ts`、`cloudfunctions/family/agent/changes.ts`）。依据 [data-model.md](data-model.md) `ChangeReview.reviewRef`、`ChangeReview.actorId`、`ChangeReview.familyId`、`ChangeReview.generation`、`ChangeReview.copyId`、`ChangeReview.mapVersion`、`ChangeReview.due`、`ChangeReview.targetSnapshotId`、`ChangeReview.baseline`、`ChangeReview.taskVersions`、`ChangeReview.digest`。
- [X] T043 [US5] 对本家提案与同来源更正按 002 T053 共用入口实现 preparation.confirmChange，锁后重核目标、基线、父子及交接版本，按选择原位更新并推进映射和视图。同版幂等，超时回滚（`cloudfunctions/family/agent/changes.ts`、`cloudfunctions/family/agent/register.ts`）。
- [X] T044 [US5] 将旧提醒和 003 交接失效接入确认事务，保留普通分工和完成记录，冲突无安全处理时禁止提交，手机日历仅提示检查（`cloudfunctions/family/reminders/commands.ts`、`cloudfunctions/family/handoff/task-link.ts`）。
- [X] T045 [US5] 接入模拟与真实变更，复用本家核对视图，支持 apply、keep、明确对应、冲突刷新及断网后查状态（`apps/miniprogram/src/services/mock/preparation.ts`、`apps/miniprogram/src/services/agent.ts`、`apps/miniprogram/src/components/ChangeScope.tsx`）。
- [X] T046 [US5] 按 claimInfo 处理创建中、同版、新版和旧版，左右「暂不更新」「更新我家」。继续支持领取后独立补漏、邀请家人和一级分工，重跑 T039–T040（`apps/miniprogram/src/pages/class/index.tsx`、`apps/miniprogram/src/pages/class/view.tsx`）。

## Phase 8: User Story 4 · 报名后自主加入个人或家庭日程 (P2)

**目标**　分开报名、加入、更新和提醒，反馈只反映当前有效家庭关联。　FR-012、FR-013、FR-014、FR-016、FR-018、FR-019、FR-020、FR-022 · SC-004、SC-005、SC-007

**独立验收**　两份报名四人加入同一家仅一条安排，一人退出仍为一家，最后一人退出为零。个人日程不公开，重报名不恢复旧提醒。

### 回归先行

- [X] T047 [P] [US4] 先用 join 与 change 全序列覆盖同家并发、多目标、只续加、改期分步确认、最后退出、失权重入和组织家庭排除（`tests/integration/activity-links.test.ts`）。
- [X] T048 [P] [US4] 先复现他人代订、个人与家庭混读、仅改标题或说明保留提醒、抢占后改派、完成、改期、拒绝、失权、解除再加及过期帮手回报（`tests/integration/activity-reminders.test.ts`）。

### 实现与验证

- [X] T049 [US4] 定义 activity.join、unlink、status 的目标分支与个人日程、成员关联和提醒投影。校验目标与版本并禁止替他人指定个人目标（`packages/contracts/src/invitation.ts`、`packages/contracts/src/task.ts`、`packages/contracts/src/reminder.ts`）。依据 [data-model.md](data-model.md) `ScheduleTarget.activityId`、`ScheduleTarget.targetKind`、`ScheduleTarget.targetId`、`ScheduleTarget.role`、`ScheduleTarget.taskId`、`ScheduleTarget.personalId`、`ScheduleTarget.adoptedRevision`、`ScheduleTarget.adoptedVersion`、`ScheduleTarget.acceptedFacts`、`ScheduleTarget.targetVersion`、`PersonalEntry.personalId`、`PersonalEntry.actorId`、`PersonalEntry.targetKey`、`PersonalEntry.version`、`PersonalEntry.done`、`PersonalEntry.doneVersion`。
- [X] T050 [US4] 注册加入和解除，事务内复核当前有效报名及成员代次，按目标复用日程、按本人维护关联。拒绝和重入旧关联不复活（`cloudfunctions/family/activity/links.ts`、`cloudfunctions/family/core/cloudbase.ts`）。依据 [data-model.md](data-model.md) `ParticipationLink.targetKey`、`ParticipationLink.actorId`、`ParticipationLink.activityId`、`ParticipationLink.targetKind`、`ParticipationLink.targetId`、`ParticipationLink.membershipGeneration`、`ParticipationLink.linkEpoch`、`ParticipationLink.linkVersion`、`ParticipationLink.state`、`ParticipationLink.updatedAt`。
- [X] T051 [US4] 实现本人个人日程、组织任务复用、接收家庭独立安排及目标核对引用，按已采用版本确认更新，保留私人覆盖和进度（`cloudfunctions/family/activity/targets.ts`、`cloudfunctions/family/activity/read.ts`）。依据 [data-model.md](data-model.md) `ActivityReview.actorId`、`ActivityReview.targetKey`、`ActivityReview.taskVersions`、`ActivityReview.due`、`Row.taskId`、`Row.targetKey`、`ActivityReview.targetVersion`、`ActivityReview.membershipGeneration`、`ActivityReview.arrangementRevision`、`ActivityReview.digest`、`Row.homeSchedule`。
- [X] T052 [US4] 按索引分批校验关联、回复和成员代次，排除组织与个人目标，双检统计与家庭版本。失权立即移除本人标记，漏页或竞争无法核实显示未知。将有效家庭数和本人标记投影到详情和汇总（`cloudfunctions/family/activity/summary.ts`、`cloudfunctions/family/invites/commands.ts`）。
- [X] T053 [US4] 将活动版本纳入日程刷新、写入和交接校验，派生待更新、不再参加、取消及剩余数，禁止从同行或报名学习分工，拒绝无效交接访问（`cloudfunctions/family/tasks/commands.ts`、`cloudfunctions/family/agent/repository.ts`、`cloudfunctions/family/handoff/task-link.ts`）。
- [X] T054 [US4] 复用现有 Job，增加个人分支，登记、抢占及发送前核对报名、关联、活动版本、实际负责人和授权。改日期、时间或地点即失效，仅改标题或说明保留，未知发送不重发（`cloudfunctions/family/reminders/commands.ts`、`cloudfunctions/maintenance/reminders.ts`）。依据 [data-model.md](data-model.md) `ActivityReminder.activityId`、`ActivityReminder.arrangementRevision`、`ActivityReminder.targetKey`、`ActivityReminder.linkVersion`、`ActivityReminder.linkEpoch`、`ActivityReminder.actorId`、`ActivityReminder.generation`、`ActivityReminder.taskVersion`、`ActivityReminder.assignmentVersion`、`ActivityReminder.membershipGeneration`、`ActivityReminder.state`。
- [X] T055 [US4] 复现独立目标、家庭去重数和失权，模拟提醒失效及重试，逐步核对两个序列，不连接真实发送（`apps/miniprogram/src/services/mock/activity.ts`、`apps/miniprogram/src/services/mock/collaboration.ts`）。
- [X] T056 [US4] 实现默认不勾选的同时加入、明示反馈、个人或家庭目标、关联解除、加入失败只续加，加入前明确可见字段（`apps/miniprogram/src/services/activity/join.ts`、`apps/miniprogram/src/pages/activity/reply.tsx`、`apps/miniprogram/src/pages/activity/mine.tsx`）。
- [X] T057 [US4] 展示新旧日程、取消或不再参加，重新报名与更新目标分开确认，解除后保留历史，发起人查看去重家庭数及各份加入标记，普通参与者只见本人标记（`apps/miniprogram/src/pages/task/index.tsx`、`apps/miniprogram/src/pages/activity/index.tsx`、`apps/miniprogram/src/components/TaskRow.tsx`）。
- [X] T058 [US4] 接入个人和家庭负责人的独立日历及微信授权，取消不互开，已导出提示自行修改，重跑 T047–T048（`apps/miniprogram/src/services/calendar.ts`、`apps/miniprogram/src/services/collaboration.ts`、`apps/miniprogram/src/components/Reminder.tsx`）。

## Phase 9: Polish · 联调与收尾

**目的**　分别验收跨入口、真实授权和量化指标，恢复环境。

- [X] T059 [P] 接入过期活动预览、两类核对、回执和失效关联的分页清理，删除前重验，失败重扫，保留防重代次与业务历史（`cloudfunctions/maintenance/retire.ts`、`cloudfunctions/maintenance/index.ts`）。
- [X] T060 [P] 核对收卡路由与分享白名单、固定封面、旧 AI 分包和模拟隔离，确保私页不默认分享（`scripts/check-weapp.mjs`）。
- [X] T061 跑类型、自动化、旧三套集成与云函数、模拟和正式小程序构建，核对新增测试确实收集，按能力开关演练停用、状态查询和撤销（`specs/004-activity-invitation/quickstart.md`）。
- [ ] T062 在独立测试云核对函数构建和配置，按数据模型第 4 节配置并核验索引、锁后重读和分页，按 SC-005、SC-007 多账号跑春游、首领告知、跨版更正四类各十次、旧卡和 AI 接力。客服未接通单列（`specs/004-activity-invitation/quickstart.md`）。
- [ ] T063 在独立测试云按 SC-003 实测二十次跨账号刷新，按 SC-004 六类各十次，另验一次结果未明后的核对重放，按 SC-007 补齐保存、同行、同时加入及跨群记录，逐步对账（`specs/004-activity-invitation/quickstart.md`）。
- [ ] T064 按 SC-005 用真实授权、维护触发和双端设备核对日历、微信提醒、角色权限、移除重入和 003 交接失效，区分受理与实际收到（`specs/004-activity-invitation/quickstart.md`）。
- [ ] T065 按 SC-006 在三种宽度两档字号验证长标题地点、键盘安全区、名单和连续打卡，检查公开预览与微信实际卡面（`specs/004-activity-invitation/quickstart.md`）。
- [ ] T066 按 SC-001、SC-002、SC-006、SC-007 分别记录十位首次发起人与另十位收卡人的耗时、可见范围理解、找回与再发结果（`specs/004-activity-invitation/quickstart.md`）。
- [X] T067 汇总各项证据与阻塞，恢复模式、清理本轮虚构数据，同步已验任务，保留其他轮次未验项（`README.md`、`specs/implementation-order.md`、`specs/004-activity-invitation/quickstart.md`）。

## 依赖与执行顺序

- T001–T002 → T003–T007。使用预置来源、活动、账号和回复可独立回归各故事。与 [005](../005-chat-to-cards/tasks.md) 联调先有 005 T019、T024、T029。
- 清单线先做 US6 T008–T017 → US5 T039–T046。005 T030 复用激活引用，005 T053 复用更正命令。002 T050、T051、T053 已落地时只扩展公开快照分支，未落地时先在同文件共建变更部分，天气和临近复查仍留原轮次。
- 活动线为 US1 T018–T024 → US2 T025–T032 → US3 T033–T038 → US4 T047–T058。先用已保存任务验证发起，005 T031 再接原卡。US3 先验组织目标和回复，US4 接入后复跑接收方、家庭统计及旧提醒场景。
- 两条线可分别准备回归。共享路由、命令注册、提醒与交接逐项串行修改。T044、T053 复用 003 T028 的失效入口。未具备安全失效时禁用冲突动作并保留无冲突流程。
- T059–T067 收尾。T062 可在清单线已接通时先做，T063–T066 按实际账号、授权和试用条件分别记录。完整原卡问答由 005 T056 验证，不阻塞独立详情测试。

## 逐故事并行示例

各行第四列可同时编写，须在执行该故事前完成共用基础。用预置数据独测，真实跨端验证按总表串联。

| 故事 | 任务范围 | 项数 | 可并行回归 |
| --- | --- | ---: | --- |
| US6 | T008–T017 | 10 | T008、T009 |
| US1 | T018–T024 | 7 | T018、T019 |
| US2 | T025–T032 | 8 | T025、T026 |
| US3 | T033–T038 | 6 | T033、T034 |
| US5 | T039–T046 | 8 | T039、T040 |
| US4 | T047–T058 | 12 | T047、T048 |

## 实施策略

**最小交付**　T001–T017 先用现有公共清单完成一次主动发布、告知、跨群去重和授权回看，联接 005 T030。新版更正入口待 US5 通过。活动的首个可用闭环另需 US1、US2，至少验清保存、转发、报名和人数一致。

**增量交付**　先验首领与各家确认更正，再验活动改期、日程、授权和退出。只使用虚构数据与独立测试环境，证据按 [quickstart.md](quickstart.md) 的 SC-001 至 SC-007 分开记录。停用时保留已发卡安全读取、状态核对、解除关联和取消。
