---
description: "001 · 家庭日程 开发任务"
---

# Tasks: 001 · 家庭日程

**输入**　[规格](spec.md) · [方案](plan.md) · [数据模型](data-model.md) · [接口](contracts/family.md) · [调研](research.md) · [验收](quickstart.md) · [样例](contracts/cases.json)

**当前进度**　第 6A 轮 T074 已验收，001 共 67/78。T075 单账号测试云已通过，B 家领取和移除再入家待 T041–T042、T055 双账号实测。T076 已完成代码、回归及模拟器联调，待 T058 和双端真机。见[第 6A 轮实测](quickstart.md#第-6a-轮实测)与[开发总表](../implementation-order.md)。

## 格式与路径

实现路径从仓库根目录起算，文档链接相对当前文件。任务号在本文件内唯一，跨清单须带需求编号。
先做「基础」，再按故事完成「回归」「本地」，全部模拟流程可用后再做「云端」与「收尾」。具体顺序见[三份清单总表](../implementation-order.md)。
同一阶段连续的 [P] 任务可在前序满足后并行。按宪法对领取和权限先写回归用例，确认能暴露缺失行为，再接入实现。
本地验收使用样例与替身，云端验收按 quickstart.md 记录实际结果。每个勾只表示该行已完成，不能用模拟结果替代真机结论。

## Phase 1: Setup · 环境准备

**目的**　建立可独立构建的小程序、共享契约与云函数工作区。

- [X] T001 基础 · 在 `package.json` 中初始化 pnpm 工作区、严格 TypeScript、Vitest 与共享依赖锁，配置 pnpm-workspace.yaml、tsconfig.base.json、pnpm-lock.yaml 及三份 quickstart 约定的脚本入口，用各自 contracts 样例驱动本地回放，云端用例分开运行。
- [X] T002 [P] 基础 · 在 `apps/miniprogram/package.json` 中初始化 Taro 4 React 微信小程序和 dev:weapp:mock、dev:weapp 构建，配置 `apps/miniprogram/config/index.ts` 使正式构建不包含模拟工具。
- [X] T003 [P] 基础 · 在 `packages/contracts/package.json` 中建立可在小程序与云函数共用的类型、运行时字段校验和导出入口 `packages/contracts/src/index.ts`。
- [X] T004 [P] 基础 · 在 `cloudfunctions/family/package.json` 中初始化 family、parse-notice、maintenance 三个 TypeScript 入口的本地构建及独立配置示例 `cloudfunctions/.env.example`，不写真实凭据。

## Phase 2: Foundational · 共享基础

**目的**　先统一数据类型、服务边界和模拟入口，完成后再开展用户故事。

- [X] T005 [P] 基础 · 在 `packages/contracts/src/common.ts` 中定义账号、家庭、时间精度、统一 ID、版本和错误返回，明确可信身份映射与当前家庭选择。依据 [data-model.md](data-model.md) `accounts.actorId`、`accounts.AppID`、`accounts.OpenID`、`accounts.最近家庭`、`families.familyId`、`families.timezone`、`families.ownerId`、`families.viewRevision`、`families.version`、`families.updatedAt`。
- [X] T006 [P] 基础 · 在 `apps/miniprogram/src/styles/theme.scss` 中依 DESIGN.md 提取暖色、字号、间距与状态，制作 `apps/miniprogram/src/assets/orange.png` 原创小橘子资源，禁止把整张样稿当页面。
- [X] T007 [P] 基础 · 在 `packages/contracts/src/membership.ts` 中定义成员、照护人及孩子分离的共享类型与校验，供首页身份选择、US6 名单和 US5 邀请共用。依据 [data-model.md](data-model.md) `memberships.familyId`、`memberships.actorId`、`memberships.role`、`memberships.state`、`memberships.caregiverId`、`memberships.membershipGeneration`、`memberships.version`、`memberships.updatedAt`、`caregivers.caregiverId`、`caregivers.label`、`caregivers.memberRef`、`caregivers.familyId`、`caregivers.version`、`caregivers.updatedAt`、`children.childId`、`children.nickname`、`children.state`、`children.familyId`、`children.version`、`children.updatedAt`。
- [X] T008 基础 · 在 `packages/contracts/src/commands.ts` 中约定命令总线、操作号、版本错误、只读投影及扩展入口，为 002 决策和 003 生命周期声明可注入接口，默认手动处理。
- [X] T009 基础 · 在 `apps/miniprogram/src/services/index.ts` 中接入会话及按构建选择的服务适配器，建立虚构 A/B 家、固定时钟、断网及延迟注入入口 `apps/miniprogram/src/services/mock/runtime.ts`，禁止模拟请求触达云端。
- [X] T010 基础 · 在 `cloudfunctions/family/core/transaction.ts` 中建立可替换的事务和仓库接口，统一版本校验、回执重放、家庭视图更新、分工变更通知和脱敏错误，引用 [002 数据模型](../002-family-agent/data-model.md) 的 `agent_controls.revision` 和 `command_receipts.operationId`。
- [X] T011 基础 · 在 `apps/miniprogram/src/app.config.ts` 中注册页面及按需扩展的路由，建立 `apps/miniprogram/src/app.tsx` 会话容器、底部安全区与仅开发可用的页面入口，建立按命令注册的 `cloudfunctions/maintenance/index.ts` 定时作业入口，云端路由由 `cloudfunctions/family/index.ts` 按命令显式注册。合并依赖后更新 `pnpm-lock.yaml` 并验证模拟构建。

## Phase 3: User Story 1 - 打开就知道今天还要做什么 (Priority: P1)

**目标**　从空首页或虚构的两日清单进入，点圆勾完成、撤销，点正文看详情。

**独立验收**　固定周二，今日两项依次完成、完成、撤销，件数为 1、0、1。模拟一次失败，原行可重试，其他行不跳位。无清单新增、重试和跨日按样例 22–23 验收。

**依赖**　无需其他故事，先用虚构家庭。

**覆盖**　FR-001、FR-002、FR-003、FR-004 · SC-002、SC-005 · 9 项

### 本地实现

- [X] T012 [US1] 本地 · 在 `packages/contracts/src/task.ts` 中区分独立待办和副本内待办的归属及去重键，实现任务事实、本家时间与完成状态的类型、校验和按日索引定义，保留 002 分工和 003 交接扩展。依据 [data-model.md](data-model.md) `tasks.taskId`、`tasks.title`、`tasks.copyId`、`tasks.sourceItemId`、`tasks.localItemId`、`tasks.sourceFacts`、`tasks.childId`、`tasks.homeSchedule`、`tasks.done`、`tasks.doneVersion`、`tasks.handoffId`、`tasks.familyId`、`tasks.version`、`tasks.updatedAt`。
- [X] T013 [P] [US1] 本地 · 在 `apps/miniprogram/src/components/TaskRow.tsx` 中实现圆勾与正文分区、读屏名称、时间不折行、负责人换行、长标题与原位错误重试。
- [X] T014 [P] [US1] 本地 · 在 `apps/miniprogram/src/services/mock/schedule.ts` 中实现 session.open、family.select、operation.status、schedule.list、task.setDone、task.create 和 task.edit 模拟行为，按样例 06–07、22–24 实现独立新增重试、跨日、筛选迟到响应、两日任务、逾期、空状态、筛选计数、勾选和同步失败回放。
- [X] T015 [US1] 本地 · 在 `apps/miniprogram/src/pages/home/state.ts` 中实现逐行串行写目标值、合并最后点击、按查询范围和请求序号丢弃旧响应、明确失败回滚和未知结果查回执。
- [X] T016 [US1] 本地 · 在 `apps/miniprogram/src/pages/home/index.tsx` 中接入今日件数、日期分组、全部完成与无待办文案、小橘子页头、列表末尾和空状态的“加一件”、我的家庭和唯一整理入口，未完成的路由随对应故事启用。
- [X] T017 [US1] 本地 · 在 `apps/miniprogram/src/pages/task/index.tsx` 中复用详情实现独立新增、标题校验、默认日期、稳定新增标识与可编辑的家庭准备时间，保留老师期限，预留孩子、负责人、建议和帮忙扩展区域。

### 云端实现与接入

- [X] T018 [US1] 云端 · 在 `cloudfunctions/family/core/cloudbase.ts` 中接入独立测试环境、可信 AppID 与 OpenID、服务端专用集合权限、索引及短事务，核验同家归属并实现 operation.status、session.open、family.select 和首次个人家庭初始化，接上 002 T005–T006 的家庭版本和回执，注册维护作业并核实调度代际。
- [X] T019 [US1] 云端 · 在 `cloudfunctions/family/tasks/commands.ts` 中实现 schedule.list、task.create、task.edit、task.setDone，分别校验独立与副本内创建、首写去重、列表范围及日期，版本冲突按最后成功结果刷新，联动视图、提醒、记忆及交接扩展。
- [X] T020 [US1] 云端 · 在 `apps/miniprogram/src/services/cloud.ts` 中接入真实家庭命令、页面返回刷新、前台 3 秒版本比对、离页停轮询、切家清缓存、跨日与切换孩子全量刷新，重放样例 06–07、22–24。

**检查点**　独立重放本故事场景，确认界面和服务返回一致。

## Phase 4: User Story 2 - 把通知和更正一起整理 (Priority: P1)

**目标**　从文字或截图得到可核对的草稿，识别失败仍能继续。

**独立验收**　输入春游原文和更正，更正后显示 07:50 与学校东门。冲突标待确认，失败保留文字可手填，原图在成功或失败后清除。

**依赖**　用独立输入页和样例，不依赖首页数据。

**覆盖**　FR-005、FR-006、FR-007、FR-008 · SC-001 · 6 项

### 本地实现

- [X] T021 [P] [US2] 本地 · 在 `packages/contracts/src/notice.ts` 中定义可编辑的通知事实、候选冲突、日期精度与截图临时记录的校验，禁止携带执行权限或分工。依据 [data-model.md](data-model.md) `temporary_uploads.uploadId`、`temporary_uploads.ownerId`、`temporary_uploads.objectRef`、`temporary_uploads.expiresAt`、`temporary_uploads.state`、`temporary_uploads.attempts`。
- [X] T022 [P] [US2] 本地 · 在 `apps/miniprogram/src/components/NoticeInput.tsx` 中实现文字粘贴、可选截图、遮挡提醒、空白校验及重试与手动补录入口。
- [X] T023 [US2] 本地 · 在 `apps/miniprogram/src/services/mock/notice.ts` 中回放样例 01–05 的原文、更正、冲突、超时和原图清理结果。
- [X] T024 [US2] 本地 · 在 `apps/miniprogram/src/pages/notice/index.tsx` 中挂载录入与解析，失败保留编辑，显示待确认字段，提供草稿结果给核对页。

### 云端实现与接入

- [X] T025 [US2] 云端 · 在 `cloudfunctions/parse-notice/index.ts` 中实现 upload.prepare、notice.parse，核验本人文件，按 002 模型契约调用 CloudBase AI 并校验输出，在 `apps/miniprogram/src/services/notice.ts` 联通真实上传、解析和手填通路。
- [ ] T026 [US2] 云端 · 在 `cloudfunctions/maintenance/uploads.ts` 中实现上传前登记、解析结束即时删除与中断重试，覆盖成功和失败，核查云函数与模型调用日志均无原文、临时地址和图片。

**检查点**　独立重放本故事场景，确认界面和服务返回一致。

## Phase 5: User Story 3 - 核对后自用，确认后再分享 (Priority: P1)

**目标**　从草稿独立保存到本家或由家长核对后分享。

**独立验收**　预置草稿加一条家庭备注，分别只保存、只预览、取消和修改后重发。旧卡不变，公开内容无私人字段，自用页能回到预览。

**依赖**　依赖 US1 的任务模型和 US2 草稿契约，验收时可以直接注入核对页。

**覆盖**　FR-009、FR-010、FR-011 · SC-001、SC-006 · 10 项

### 本地实现

- [X] T027 [P] [US3] 本地 · 在 `packages/contracts/src/source.ts` 中实现来源清单的归属、行标识、修订和核对范围校验。依据 [data-model.md](data-model.md) `sources.sourceId`、`sources.authorId`、`sources.homeFamilyId`、`sources.revision`、`sources.reviewedItems`、`sources.itemId`、`sources.version`、`sources.updatedAt`。
- [X] T028 [P] [US3] 本地 · 在 `packages/contracts/src/public-list.ts` 中定义公开快照白名单、独立返回类型和唯一引用，禁止整对象透传。依据 [data-model.md](data-model.md) `class_snapshots.snapshotId`、`class_snapshots.sourceId`、`class_snapshots.sourceRevision`、`class_snapshots.refDigest`、`class_snapshots.publicItems`、`class_snapshots.state`。
- [X] T029 [P] [US3] 本地 · 在 `packages/contracts/src/copy.ts` 中定义自用和领取共用的副本键、建单状态、固定版本和续建游标。依据 [data-model.md](data-model.md) `family_copies.copyId`、`family_copies.familyId`、`family_copies.sourceId`、`family_copies.snapshotId`、`family_copies.state`、`family_copies.cursor`、`family_copies.itemCount`、`family_copies.version`、`family_copies.updatedAt`。
- [X] T030 [US3] 本地 · 在 `apps/miniprogram/src/components/PublicItems.tsx` 中实现核对、班级预览、收卡页共用的时间地点及公开事项行，支持更正、排除疑点和空清单提示。
- [X] T031 [US3] 本地 · 在 `apps/miniprogram/src/services/mock/source.ts` 中模拟本人自用、预览、取消、改版及重领，草稿与本家新增行分开，覆盖样例 08。
- [X] T032 [US3] 本地 · 在 `apps/miniprogram/src/pages/review/index.tsx` 中接入增删改、仅本家标记、待确认、加入我家及独立预览，接回 US2 草稿和本人任务详情。
- [X] T033 [US3] 本地 · 在 `apps/miniprogram/src/pages/preview/index.tsx` 中构建独立预览与安全封面，阻止空分享和私有字段，开发模式只模拟转发，返回保留编辑。

### 云端实现与接入

- [X] T034 [US3] 云端 · 在 `cloudfunctions/family/sources/commands.ts` 中实现 source.save、class.preview、class.activate，核验整理人、快照版本和公开字段，旧卡保持原样。
- [X] T035 [US3] 云端 · 在 `cloudfunctions/family/copies/materialize.ts` 中实现本人 sourceId 自用与后续领取共用的唯一副本写入、分批续建及首次分工入口，接通 checklist.claim 自用分支，002 尚未启用时保留手选或待安排。
- [X] T036 [US3] 云端 · 在 `apps/miniprogram/src/services/share.ts` 中接入手动触发的微信分享、随机引用与独立封面，拒绝私密页面默认转发，取消不标送达。

**检查点**　独立重放本故事场景，确认界面和服务返回一致。

## Phase 6: User Story 4 - 从群里一键领取到我家 (Priority: P1)

**目标**　持卡人一键领取到自己的家庭，重试不覆盖原安排。

**独立验收**　使用固定快照，同家两人并发领取并中断重试。只有一个副本。A 家勾选不改变 B 家，B 无法读取 A 家成员。

**依赖**　复用 US3 的快照和副本写入，固定快照可跳过分享界面。

**覆盖**　FR-012、FR-013、FR-014 · SC-003、SC-004、SC-006 · 6 项

### 授权与去重回归

- [X] T037 [US4] 回归 · 在 `tests/integration/claims.test.ts` 中按样例 08–10 先覆盖自用领回、重复与并发领取、中断恢复、旧版卡和跨家庭越权，隔离模拟端与真实云端用例。

### 本地实现

- [X] T038 [P] [US4] 本地 · 在 `apps/miniprogram/src/services/mock/claim.ts` 中实现 A/B 家卡片切换与首次领取、已领取、失效和重试状态，保留本家进度。
- [X] T039 [P] [US4] 本地 · 在 `apps/miniprogram/src/pages/class/view.tsx` 中复用公开事项行，构建时间地点优先的收卡界面、当前家庭、加入我家与查看已有清单入口。
- [X] T040 [US4] 本地 · 在 `apps/miniprogram/src/pages/class/index.tsx` 中接通模拟卡落地、家庭切换和返回我家，同家两人领取及断网重试复用同一副本。

### 云端实现与接入

- [ ] T041 [US4] 云端 · 在 `cloudfunctions/family/copies/claim.ts` 中实现 class.open 和 checklist.claim 公开分支，校验引用用途和目标成员，复用 materialize 写入，单独记录其他账号实际打开。
- [ ] T042 [US4] 云端 · 在 `apps/miniprogram/src/services/claim.ts` 中联通真实收卡、创建中轮询与同号恢复，跑通重复、并发和中断各五轮，核验无重复任务或 Agent 重算。

**检查点**　独立重放本故事场景，确认界面和服务返回一致。

## Phase 7: User Story 6 - 添加照护人，分清每个孩子的待办 (Priority: P1)

**目标**　添加孩子、祖辈及其他亲属，区分照顾对象和负责人。

**独立验收**　空首页登记大宝、二宝、奶奶、舅舅，两条同名接送只完成一条。切换孩子计数分别为零和一，改名与移除后任务保留。

**依赖**　依赖 US1 的首页与详情。可用预置待办独立验证。

**覆盖**　FR-019、FR-020、FR-021、FR-022 · SC-007 · 6 项

### 本地实现

- [X] T043 [P] [US6] 本地 · 在 `apps/miniprogram/src/services/mock/roster.ts` 中模拟默认称呼、管理员自绑、孩子和照护人的增改移除，按样例 12–14 保留稳定关联。
- [X] T044 [P] [US6] 本地 · 在 `apps/miniprogram/src/components/TaskPeople.tsx` 中制作“哪个孩子”和“谁负责”两个可留空的选择器，支持自定义亲属，孩子不作负责人。
- [X] T045 [US6] 本地 · 在 `apps/miniprogram/src/pages/family/index.tsx` 中建立我的家庭独立入口、孩子与家人分组、绑定本人及移除提示，空首页可进入。
- [X] T046 [US6] 本地 · 在 `apps/miniprogram/src/pages/home/child-filter.tsx` 中接入首页多孩筛选与件数，验证同版本切换和迟到响应，联通独立新增及详情分工和给另一孩子新增同名任务，显示家庭版校服文案。

### 云端实现与接入

- [X] T047 [US6] 云端 · 在 `cloudfunctions/family/roster/commands.ts` 中实现 family.roster、child.save、child.remove、caregiver.save、caregiver.remove、caregiver.bindSelf，清除失效关联并保留进度和管理员身份。
- [X] T048 [US6] 云端 · 在 `apps/miniprogram/src/services/roster.ts` 中切换真实名单服务，对照两孩子同名任务、改名、移除、重新添加及同名新人不继承授权。

**检查点**　独立重放本故事场景，确认界面和服务返回一致。

## Phase 8: User Story 5 - 邀请家人一起准备 (Priority: P2)

**目标**　通过单次邀请共同安排任务，负责人可主动添加手机日历事件或开启微信单次提醒。

**独立验收**　让奶奶接受邀请后打卡，另一成员 5 秒内可见。重复邀请、移除后旧入口均不越权。分别核对日历写入和系统提醒。七种微信提醒场景中仅正常授权者收到一次。

**依赖**　复用 US6 照护人、US1 任务。接送用 002、003 契约替身做独立验收。

**覆盖**　FR-015、FR-016、FR-017、FR-018 · SC-004、SC-008 · 10 项

### 授权与去重回归

- [X] T049 [US5] 回归 · 在 `tests/integration/family-access.test.ts` 中按样例 11–12、22 先覆盖独立待办跨家访问、伪造副本、受邀前不可见、空称呼、单次接受、移除立即失权、伪造归属及跨家读写。

### 本地实现

- [X] T050 [P] [US5] 本地 · 在 `packages/contracts/src/invite.ts` 中建立邀请校验、单次接受状态、按照护人编号定位和本人称呼校验。依据 [data-model.md](data-model.md) `invitations.inviteId`、`invitations.familyId`、`invitations.caregiverId`、`invitations.refDigest`、`caregivers.displayName`、`invitations.expiresAt`、`invitations.state`、`invitations.acceptedBy`、`invitations.version`、`invitations.updatedAt`。
- [X] T051 [P] [US5] 本地 · 在 `packages/contracts/src/reminder.ts` 中建立负责人单次提醒契约、到期扫描索引和发送状态。依据 [data-model.md](data-model.md) `reminders.reminderId`、`reminders.taskId`、`reminders.actorId`、`reminders.assignmentVersion`、`reminders.fireAt`、`reminders.templateKey`、`reminders.state`、`reminders.generation`、`reminders.attemptId`、`reminders.familyId`、`reminders.version`、`reminders.updatedAt`。
- [X] T052 [US5] 本地 · 在 `apps/miniprogram/src/services/mock/collaboration.ts` 中回放邀请接受、撤销、改派及样例 15–21，模拟授权结果，不请求真实订阅。
- [X] T053 [US5] 本地 · 在 `apps/miniprogram/src/pages/invite/index.tsx` 中接通名单邀请、共享范围说明、填写称呼并确认、取消、接受、重复使用及移除反馈。
- [X] T054 [US5] 本地 · 在 `apps/miniprogram/src/components/Reminder.tsx` 中优先提供本人确认的手机日历添加，处理重复规则、提前量、防重复点击和改期提示。单独提供微信单次提醒，区分未绑定、拒绝、无模板和关闭状态。

### 云端实现与接入

- [ ] T055 [US5] 云端 · 在 `cloudfunctions/family/invites/commands.ts` 中实现 invite.create、invite.inspect、invite.accept、invite.cancel、member.remove，核对邀请与成员代次，将加入和移除通知 003 复核响应身份，移除时联动撤销旧分工、提醒、记忆及外部授权。
- [X] T056 [US5] 云端 · 在 `cloudfunctions/family/reminders/commands.ts` 中实现 reminder.options、reminder.enable、reminder.disable，核对当前负责人和时间，任务变更时使旧提醒失效。
- [ ] T057 [US5] 云端 · 在 `cloudfunctions/maintenance/reminders.ts` 中接入测试环境适用的调度器，独占发送尝试，发送前复核资格，未知结果不盲重发。
- [ ] T058 [US5] 云端 · 在 `apps/miniprogram/src/services/collaboration.ts` 中接入真实邀请和本人主动订阅，核实 AppID 模板、发送通道、七种微信提醒与双端同步结果。按 quickstart 在安卓和 iOS 分别验收日历写入与提醒。

**检查点**　独立重放本故事场景，确认界面和服务返回一致。

## Phase 9: 原有流程联调与验收 · SC-001 至 SC-008

**目的**　在各故事联通后核对跨模块行为、生产配置与验收结果。

- [ ] T059 收尾 · 在 `apps/miniprogram/config/index.ts` 中核查正式构建不含模拟身份、开发入口、原始样例或凭据，验证 320/375/430 宽度、大字与读屏。
- [ ] T060 收尾 · 在 `specs/001-family-schedule/quickstart.md` 中执行 test:family-schedule 及集成脚本，对照 SC-001 至 SC-008 记录真机、并发、两轮试用和未验证项，清理测试作业。

## Phase 10: US2 增量 · 从微信 AI 打开通知草稿 (P1)

**目标**　点卡片直达核对页。先跑通接收、编辑和退出，提交能力在 US3 增量接通。

**依赖**　第二轮已完成的 T009、T011、T021–T024、T030、T032。使用模拟会话与固定时钟，无需云端解析或客服回调。

**独立验收**　按 [AI-01 至 AI-03、AI-07](quickstart.md#微信-ai-接力验收) 先直调再从对话打开。两张卡乱序不串页，退出无写入，入口关闭仍可手填。

**覆盖**　FR-005–FR-008、FR-023 · SC-009 · 8 项

### 接力回归

- [X] T061 [P] [US2] 回归 · 在 `tests/family-schedule/ai-notice.test.ts` 用[卡片样例](contracts/wechat-ai.md)对照原子接口与主包校验，覆盖集合更正、回执截止、冲突、相对日期、空内容、多活动、越界索引、伪造身份和未知版本。先确认演示版的四段文字不能同时保留两项时间。
- [X] T062 [P] [US2] 回归 · 在 `tests/family-schedule/ai-handoff.test.ts` 用可控时钟回放页面与载荷两种到达顺序、双卡交错、重复回调、路径或模式错误、超时、退出与切家后迟到。断言每页最多领取一次，普通录入路由不受影响。

### 本地实现

- [X] T063 [US2] 本地 · 在 `packages/contracts/src/ai-notice.ts` 定义[接力契约](contracts/wechat-ai.md)的严格输入和版本化载荷，复用 noticeSchema、pending 和日期校验，检查 dateHints 的行引用，从 `packages/contracts/src/index.ts` 导出。依据 [data-model.md](data-model.md#微信-ai-草稿与家庭来源) `卡片接力数据.schemaVersion`、`卡片接力数据.draftRef`、`卡片接力数据.createdAt`、`卡片接力数据.notice`、`卡片接力数据.dateHints`。
- [X] T064 [P] [US2] 本地 · 在 `apps/miniprogram/src/skills/notice/SKILL.md`、`apps/miniprogram/src/skills/notice/mcp.json`、`apps/miniprogram/src/skills/notice/index.js` 和 `apps/miniprogram/src/skills/notice/apis/draftNotice.js` 实现独立技能。固定核对页与 mode，生成一次引用，随结果复用。只返回候选项和核对提示，不透传原文，不调用家庭命令或模型。用 T061 核对独立校验与主包一致。
- [X] T065 [P] [US2] 本地 · 在 `apps/miniprogram/src/services/ai-handoff.ts` 实现页面实例与载荷的双向匹配，在 `apps/miniprogram/src/app.tsx` 会话初始化前注册一次监听。处理缺少接口、卸载、超时、切家清理与迟到事件。依据 [data-model.md](data-model.md#微信-ai-草稿与家庭来源) `待接力页面.pageId`、`待接力页面.path`、`待接力页面.payload`、`待接力页面.receivedAt`。
- [X] T066 [US2] 本地 · 在 `apps/miniprogram/src/app.config.ts` 和 `apps/miniprogram/config/index.ts` 接入独立分包、按需注入与构建开关。在 `scripts/check-weapp.mjs` 检查开启时两个构建目录的技能注册、必需文件、固定页面和依赖隔离，关闭后无悬空声明，正式包不含模拟样例。
- [X] T067 [US2] 本地 · 在 `apps/miniprogram/src/pages/review/index.tsx` 和 `apps/miniprogram/src/services/review.ts` 分开处理接力、普通草稿和已有来源。只在接力路径按页面 ID 消费、校验并核对，跨日提示重新确认。无法取原生 ID 时按方案用 `apps/miniprogram/src/pages/ai-entry/index.js` 转交一次性键并同步固定路径。缺载荷时可手填或回首页，T073 前接力草稿不开放提交。
- [X] T068 [US2] 验收 · 在 `specs/001-family-schedule/quickstart.md` 分列 AI-01–03、AI-07 的本地回放、工具直调、真实对话出卡和冷启动、热启动点卡证据。记录重开时引用是否一致及超时发生环节。真实对话未通过时保留模拟开发路径，不把直调成功记作真机通过。

## Phase 11: US3 增量 · 核对后保存到当前家庭 (P1)

**目标**　只有整理人明确加入或预览才创建私人来源。同一结果可重试和恢复，沿用原有分工与打卡。

**依赖**　复用 T027–T033、T037–T040。用虚构卡片注入独立验证，不等待微信 AI 真机权限。T073 需要 T067。云端阶段按下列任务标注接入。

**独立验收**　按 [AI-04、AI-05](quickstart.md#微信-ai-接力验收) 分别丢弃保存和领取回应、并发编辑、切家和重新入家。只有一个来源与本家副本。预览不领取，B 家仅获公开内容。

**覆盖**　FR-009–FR-014、FR-017、FR-023 · SC-003、SC-004、SC-009 · 7 项

### 来源与权限回归

- [X] T069 [US3] 回归 · 在 `tests/family-schedule/ai-source.test.ts` 按 AI-04、AI-05 先复现同卡重开创建第二来源的问题，覆盖同号换参、跨代次重放、错误作者、两家同名活动、不同引用、领取中断与用户只预览。检查未确认时不写入，恢复不调用 notice.parse，公共卡、URL 与日志不带私人信息。

### 本地实现

- [X] T070 [US3] 本地 · 在 `packages/contracts/src/commands.ts`、`packages/contracts/src/lists.ts` 和 `packages/contracts/src/source.ts` 补齐会话代次、source.resolveDraft 入参与结果、首次 source.save 的引用和预期代次组合校验。保持普通来源和公开视图兼容。依据 [data-model.md](data-model.md) `memberships.membershipGeneration`、`已保存来源关联.draftRef`、`已保存来源关联.authorId`、`已保存来源关联.homeFamilyId`、`已保存来源关联.sourceId`、`已保存来源关联.membershipGeneration`。
- [X] T071 [US3] 本地 · 在 `apps/miniprogram/src/services/mock/runtime.ts`、`apps/miniprogram/src/services/mock/store.ts` 和 `apps/miniprogram/src/services/mock/source.ts` 补全模拟身份代次与来源关联，兼容旧本地数据。模拟首次写入事务、重开查询、冲突返回与重新入家，已有副本复用原领取逻辑。跑通 T069 的服务用例。
- [X] T072 [US3] 本地 · 在 `apps/miniprogram/src/services/ai-review.ts` 绑定核对会话并查询原来源。未保存候选过期提示重新整理，已保存读取当前版本。固定行标识和分步操作号，响应未知先查状态，版本竞争重新核对，切家丢弃旧结果。依据 [data-model.md](data-model.md) `核对会话.draftRef`、`核对会话.actorId`、`核对会话.familyId`、`核对会话.membershipGeneration`、`核对会话.reviewedItems`、`核对会话.revision`、`核对会话.operationId`、`sources.itemId`。
- [X] T073 [US3] 本地 · 在 `apps/miniprogram/src/pages/review/index.tsx` 接通 T072，显示目标家庭。确认加入时依次保存、领取，处理中不报成功，已完成只打开原副本。预览单独走 class.preview，公开前处理疑点。会话不可核验时保留本页编辑并提供重试。用 T069 和普通粘贴回归验证。

### 云端实现与接入

- [X] T074 [US3] 云端 · T018–T020、T034–T035 完成后，在 `cloudfunctions/family/core/cloudbase.ts` 与 `cloudfunctions/family/sources/commands.ts` 接入会话代次、只读恢复和来源关联唯一事务，在 `apps/miniprogram/src/services/cloud.ts` 接通调用。按[接力契约](contracts/wechat-ai.md)逐次检查可信身份、当前家庭、作者与成员代次，先验权再重放，旧版预览不能覆盖新编辑。依据 [data-model.md](data-model.md) `memberships.state`、`memberships.membershipGeneration`、`已保存来源关联.draftRef`、`sources.revision`、`family_copies.state`。
- [ ] T075 [US3] 云端 · 在 `tests/integration/ai-source.test.ts` 用测试账号重放 T069 与同卡并发，验证云端只有一个来源与副本、分工进度保留。T036、T041–T042 后核对 B 家领取，T055 后核对移除再加入，记录拒绝结果与真实读写数，清理虚构数据。

## Phase 12: US5 增量 · 从已保存日程添加手机提醒 (P2)

**目标**　负责人从 AI 生成的本家任务进入已有提醒组件，按本人意愿选择提醒。

**独立验收**　注入本人负责的明确时间任务，取消日历授权后仍可打卡。替换成未绑定称呼后不出现成功提示。

**覆盖**　FR-018、FR-023 · SC-008、SC-009 · 1 项

- [ ] T076 [US5] 联调 · T054 和 T073 后在 `apps/miniprogram/src/pages/task/index.tsx` 复用 Reminder，检查明确时间、当前负责人和本人授权，补齐从已保存任务进入的缺口。T058、T074 后在 `specs/001-family-schedule/quickstart.md` 按 AI-06 记录两端单次、重复、拒绝、取消和改期。分别核实系统写入与到点提醒，不代订微信通知。

## Phase 13: Polish · 接力回归与首版边界

- [X] T077 收尾 · 在 `specs/001-family-schedule/quickstart.md` 的后续订阅设计演练中补充按家庭共享的模拟输入与预期，推演有效期、交易重放、最后一次额度竞争和跨周期对账。只做纸面验证，首版不建表、不调用支付、不限制使用。依据 [data-model.md](data-model.md#未来的家庭订阅) `订阅权益.familyId`、`订阅权益.benefitKey`、`订阅权益.version`、`订阅权益.validFrom`、`订阅权益.validUntil`、`订阅权益.state`、`订阅权益.policyVersion`、`购买凭证.provider`、`购买凭证.transactionId`、`购买凭证.payerId`、`购买凭证.familyId`、`购买凭证.effectivePeriod`、`购买凭证.state`、`家庭用量.familyId`、`家庭用量.feature`、`家庭用量.periodId`、`家庭用量.limit`、`家庭用量.reserved`、`家庭用量.used`、`家庭用量.version`、`用量明细.familyId`、`用量明细.actorId`、`用量明细.membershipGeneration`、`用量明细.feature`、`用量明细.operationId`、`用量明细.periodId`、`用量明细.state`、`用量明细.attemptId`。
- [ ] T078 收尾 · 在 `specs/001-family-schedule/quickstart.md` 汇总 AI-01–07 与 SC-009 结果。执行类型检查、家庭测试、双构建和独立云端验证，复核窄屏与大字、关闭技能后的普通流程、两入口零扣费及测试数据清理。区分已验证、失败和未验证，缺真机证据时保留未完成状态。

## 依赖与执行顺序

```text
准备 → 共享基础 → US1 待办、US2 整理
US1 + US2 → US3 核对与发布 → US4 领取
US1 → US6 家庭名单 → US5 邀请与提醒
第二轮 → US2 接力 T061–T067 → T068 记录实测进展
US3 样例 T069–T072 + T067 → T073 本地保存
T073 + T018–T020、T034–T035 → T074 → T075 权限与恢复
T073 + T054 → US5 增量 T076（真机联调另需 T058、T074）
US1–US6 原流程 → T059–T060，增量验收 → T077–T078
```

图中依赖按本地、云端两轮分别应用。云端实现还依赖本故事的本地版本。接口替身只用于独立验证。

## 每个故事的并行示例

| 故事 | 起点 | 可同时执行 | 独立文件 |
| --- | --- | --- | --- |
| US1 | T012 后 | T013、T014 | TaskRow.tsx、schedule.ts |
| US2 | 具备本阶段依赖后 | T021、T022 | notice.ts、NoticeInput.tsx |
| US2 接力 | 第二轮完成后 | T061、T062 | ai-notice.test.ts、ai-handoff.test.ts |
| US2 接力 | T063 后 | T064、T065 | skills/notice、ai-handoff.ts 与 app.tsx |
| US3 | 具备本阶段依赖后 | T027、T028、T029 | source.ts、public-list.ts、copy.ts |
| US4 | T037 后 | T038、T039 | claim.ts、view.tsx |
| US6 | 具备本阶段依赖后 | T043、T044 | roster.ts、TaskPeople.tsx |
| US5 | T049 后 | T050、T051 | invite.ts、reminder.ts |

## 实施策略

首个可演示版本先跑 T001–T017，用春游样例验证待办、计数、撤销和失败恢复。
再串起整理、自用、预览、领取及多孩分工，最后接入 P2 邀请、手机日历与微信单次提醒。
云端阶段先做 T018–T020，再按故事顺序接入其余云端命令。

T061–T073 已可在开发者工具中演示对话接力与本地保存，真机缺口单独追踪。T077 仅核对未来策略，首版无付费功能。

共 78 项，含 23 项标记为可并行。US1 9 项、US2 14 项、US3 17 项、US4 6 项、US6 6 项、US5 11 项，另有 15 项准备、基础与收尾。
