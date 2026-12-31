---
description: "005 · 小橘对话式智能创建 开发任务"
---

# Tasks: 005 · 小橘对话式智能创建

**输入**　[规格](spec.md) · [方案](plan.md) · [数据模型](data-model.md) · [调研](research.md) · [对话](contracts/chat.md) · [动作](contracts/actions.md) · [样例](contracts/cases.json) · [验收](quickstart.md)

**当前进度**　55/63，其中 26 项可在同组并行。按[开发总表](../implementation-order.md)跨清单执行，旧轮次独立计数。

路径从仓库根目录起算，缺少的文件在对应任务中创建。编号为本清单局部编号。先写回归并确认能暴露缺失行为，再实现并重跑。同阶段只有连续的 [P] 组可在前置满足后并行。每项以该行的交付及验证为准，仅实际完成后勾选。独立测试云、真机、多账号和试用受阻时保留未勾，继续无依赖工作。

005 管理会话、卡片和分步执行。名单、反馈、更正事务与活动行为复用 [004](../004-activity-invitation/tasks.md)，帮忙走 [003](../003-share-task/tasks.md)。适配器可用预置数据独测，真实能力未接入时不可提示成功。

## Phase 1: Setup · 环境准备

**目的**　建立回归基线，保留现有模拟时钟和微信 AI 入口。

- [X] T001 [P] 将对话单测及 chat-*.test.ts 加入默认收集，隔离原有 integration 分组，记录类型检查、全量测试与构建基线（`vitest.config.mts`、`package.json`）。
- [X] T002 [P] 根据 contracts/cases.json 准备可注入日期、多家庭身份和可控乱序响应，分离输入与期望，禁止把答案传给模型（`tests/chat-to-cards/fixtures.ts`）。

## Phase 2: Foundational · 共用基础

**目的**　建立可信识别边界和会话隔离。后续故事先通过本阶段的越权、去重与故障回归。

- [X] T003 [P] 先复现切家、重入新代次、删除和旧请求迟到导致的跨会话串卡（`tests/chat-to-cards/scope.test.ts`）。
- [X] T004 [P] 先覆盖冒用身份、重复操作号、并发抢额度、预算不足、超时后查状态以及新旧解析命令隔离（`tests/integration/chat-guard.test.ts`）。
- [X] T005 定义会话轮次、片段状态和 chat.interpret、chat.recognitionStatus 的严格输入和候选联合类型，限定文本片段、上海参考日及证据，拒绝未知字段和可执行命令（`packages/contracts/src/chat.ts`、`packages/contracts/src/index.ts`）。依据 [data-model.md](data-model.md) `Turn.turnId`、`Turn.seq`、`Turn.state`、`Turn.quotedCardId`、`Turn.baseEditRev`、`Turn.parts`、`Part.partId`、`Part.order`、`Part.kind`、`Part.attempt`、`Part.status`。
- [X] T006 [P] 实现会话生命周期、冻结当前身份和引用、异步回调校验及离开清空，重跑 T003（`apps/miniprogram/src/services/chat/session.ts`）。依据 [data-model.md](data-model.md) `Scope.actorId`、`Scope.familyId`、`Scope.membershipGeneration`、`Scope.sessionEpoch`、`Conversation.conversationId`、`Conversation.scope`、`Conversation.turnSeq`、`Conversation.cardIds`、`Conversation.focusCardId`、`Conversation.pendingChoice`、`Conversation.scrollAnchor`。
- [X] T007 [P] 实现识别号和预算同事务预留、本人查状态、结果未知不自动重试及到期回收，不保存输入与回复正文（`cloudfunctions/parse-notice/guard.ts`、`cloudfunctions/maintenance/retire.ts`）。依据 [data-model.md](data-model.md) `ParseGuard.actorId`、`ParseGuard.action`、`ParseGuard.partId`、`ParseGuard.attempt`、`ParseGuard.startedAt`、`ParseGuard.due`、`ParseGuard.kind`、`ParseGuard.state`、`ParseGuard.outcome`、`UsageWindow.reserved`、`UsageWindow.used`、`UsageWindow.limit`、`UsageWindow.due`、`ParseGuard.operationId`、`UsageWindow.environment`、`UsageWindow.actorId`、`UsageWindow.channel`、`UsageWindow.window`。
- [X] T008 注册状态查询，接入独立的模拟和云端适配、环境开关、超时降级及日志脱敏，未启用时保留旧入口，重跑 T004（`cloudfunctions/parse-notice/index.ts`、`apps/miniprogram/src/services/chat/adapter.ts`、`apps/miniprogram/src/services/cloud.ts`、`apps/miniprogram/src/services/mock/index.ts`）。

## Phase 3: User Story 1 · 贴春游通知，直接拿到可办清单 (P1)

**目标**　发文字、改原卡、补漏、加入日程再分工打卡。　FR-001、FR-003、FR-005、FR-006、FR-008、FR-016、FR-017、FR-018 · SC-001

**独立验收**　固定 2026-12-28。更正后只有 29 日回执和 30 日学校东门集合两件可分工。勾水壶不完成春游，重试不重复。

### 回归先行

- [X] T009 [P] [US1] 先断言原文和更正归同卡，日期排序、候选冲突、建议手改和删除、子项打卡及无记忆降级（`tests/chat-to-cards/spring.test.ts`）。
- [X] T010 [P] [US1] 先覆盖同卡双击、创建中断、回执过期、身份变动、未点击零写入及已有分工与勾选不被重建（`tests/integration/chat-save.test.ts`）。
- [X] T011 [P] [US1] 按 contracts/chat.md 验证伪造证据、模型截断、中文时间、空输入、提示注入、迟到回复和只传新片段（`tests/integration/chat-interpret.test.ts`）。

### 实现与验证

- [X] T012 [US1] 定义草稿及行校验、可编辑空态、稳定键、手改版本和删除标记，排序不换键（`apps/miniprogram/src/services/chat/card.ts`）。依据 [data-model.md](data-model.md) `ChatCard.cardId`、`ChatCard.conversationId`、`ChatCard.kind`、`ChatCard.title`、`ChatCard.editRev`、`ChatCard.typeOrigin`、`ChatCard.rows`、`ChatCard.hints`、`ChatCard.preparation`、`ChatCard.plans`、`ChatCard.issues`、`ChatCard.bindings`、`ChatCard.proposal`、`CardRow.itemId`、`CardRow.kind`、`CardRow.title`、`CardRow.date`、`CardRow.time`、`CardRow.place`、`CardRow.candidates`、`CardRow.scope`、`CardRow.manualFields`、`CardRow.origin`、`CardRow.fieldRev`、`CardRow.tombstones`。
- [X] T013 [P] [US1] 复用混元生成配置，抽取当前文字事实和更正，校验 UTF-16 范围、相对日期与时间证据，冲突退回待确认（`cloudfunctions/parse-notice/interpret.ts`、`cloudfunctions/parse-notice/notice.ts`）。
- [X] T014 [P] [US1] 复用 activityGroups 按时间和截止分组，区分接送、独立动作与物品，按稳定键映射一级计划及提示下标（`apps/miniprogram/src/services/chat/group.ts`、`packages/contracts/src/activity.ts`）。依据 [data-model.md](data-model.md) `ActivityGroup.groupKey`、`ClaimPlan.index`。
- [X] T015 [US1] 注册文字识别并串通发送、逐段反馈、顺序归并和仅修补明确字段。重复片段不增卡，失败可手填，重跑 T011（`cloudfunctions/parse-notice/index.ts`、`apps/miniprogram/src/services/chat/turn.ts`、`apps/miniprogram/src/services/mock/notice.ts`）。
- [X] T016 [US1] 接 preparation.preview，复核家庭、孩子、编辑和偏好版本，分阶段标注理由，保留编辑、忽略及删除，失败仍展示事实（`apps/miniprogram/src/services/chat/preparation.ts`、`apps/miniprogram/src/components/Preparation.tsx`）。依据 [data-model.md](data-model.md) `ChatCard.preparation`、`ChatCard.hints`、`Suggestion.actionKey`、`Suggestion.phase`、`Suggestion.state`、`PreparationDraft.decisions`。
- [X] T017 [US1] 抽取原核对页自用流程，在当前页面首次提交前冻结每卡的 chat_ 来源键、操作号和目标，双击共用进行中的请求，结果未明时先查证，source.save 后 checklist.claim 一次加入全部一级待办，续建查 source.resolveDraft，目标失效不转存（`apps/miniprogram/src/services/chat/save.ts`、`apps/miniprogram/src/services/review.ts`、`apps/miniprogram/src/services/claim.ts`）。依据 [data-model.md](data-model.md) `Source.sourceId`、`Source.authorId`、`Source.homeFamilyId`、`Source.generation`、`Source.revision`、`Source.reviewedItems`、`Source.preparation`、`DraftLink.draftRef`、`Receipt.actorId`、`Receipt.familyId`、`Receipt.operationId`、`Receipt.command`、`Receipt.payloadDigest`、`Receipt.generation`、`Receipt.resultId`、`Receipt.expiresAt`、`DraftLink.authorId`、`DraftLink.homeFamilyId`、`DraftLink.membershipGeneration`、`DraftLink.sourceId`。
- [X] T018 [US1] 按调研第 7 节用 Taro ScrollView 和 Textarea 实现「小橘整理」消息区、固定文字输入和加号手填、卡内核对、查看改动和加入日程。复用 HomePlans，分列老师要求和仅我家建议，保留首页「加一件」（`apps/miniprogram/src/pages/notice/index.tsx`、`apps/miniprogram/src/pages/notice/index.scss`、`apps/miniprogram/src/components/ChatCard.tsx`）。
- [X] T019 [US1] 重跑 T009–T011，在模拟器依次核对 08:00 改 07:50、地点不变、建议不复活、保存前首页不变、仅一级分工和重复打卡。记录本地结果（`specs/005-chat-to-cards/quickstart.md`）。

## Phase 4: User Story 2 · 分清不同目的，改对原卡 (P1)

**目标**　同轮分卡，明确引用直接改，歧义先选择，已生效事项只提议变更。　FR-003、FR-004、FR-005、FR-006、FR-012、FR-016 · SC-002

**独立验收**　正反顺序发送购物和徒步，保存一张不影响另一张。含糊的“改成周日”先选卡，明确指代只改命中卡。

### 回归先行

- [X] T020 [P] [US2] 用contracts/cases.json 十组歧义样例先覆盖同名场次、不同孩子、引用、空提问、删除后迟到、类型转换及跨卡误改（`tests/chat-to-cards/focus.test.ts`）。
- [X] T021 [P] [US2] 用虚构候选先验证四类意图、单行多目的、否定和禁止要求、补丁与单纯查询分支，真实盲测另记（`tests/integration/chat-intent.test.ts`）。

### 实现与验证

- [X] T022 [US2] 扩展 create、amend、query、clarify，支持同句分意图、相对分钟和跨年，截断或无证据明确提示，不猜测对外意图（`cloudfunctions/parse-notice/interpret.ts`、`packages/contracts/src/chat.ts`）。
- [X] T023 [US2] 按引用、事件、孩子、日期和角色定位，按对象及阶段去重，用户选型优先。保护手改，已保存改动仅生成差异提案（`apps/miniprogram/src/services/chat/merge.ts`）。依据 [data-model.md](data-model.md) `ChatCard.typeOrigin`、`ChatCard.proposal`、`CardRow.manualFields`、`CardRow.fieldRev`。
- [X] T024 [US2] 接多卡引用、就地消歧、改类型和定位缺项，默认私人。换家仅复用可公开事实并重算建议，已绑定卡转换不继承授权。展示各类动作和生效条件，重跑 T020–T021 与正反顺序样例（`apps/miniprogram/src/services/chat/turn.ts`、`apps/miniprogram/src/components/ChatCard.tsx`）。
- [ ] T025 [US2] 在独立测试云具备 T024 对应版本后，按 SC-002 随机盲测四类各十条及十组歧义，分别记录首判和错误写入数（`specs/005-chat-to-cards/quickstart.md`）。

## Phase 5: User Story 3 · 在卡片上选择自用、发布或帮忙 (P1)

**目标**　按类型、权限与步骤展示动作，分开处理成功、取消和未知。　FR-007、FR-008、FR-009、FR-010、FR-011、FR-012、FR-016、FR-017 · SC-004

**独立验收**　用四种草稿和奶奶负责的接送逐一取消、双击及重开。老师可只发布，邀请先自用，帮忙未核实不改责任。

### 回归先行

- [X] T026 [P] [US3] 先验证四类按钮、输入内代发指令零副作用、私有行不可提升、同号换载荷和仅手动重试未完成步骤（`tests/chat-to-cards/actions.test.ts`）。
- [X] T027 [P] [US3] 先验证 card.resolve 的四种定位、分享引用拒绝、回执过期、不同作者和旧成员代次隔离（`tests/integration/chat-resolve.test.ts`）。

### 实现与验证

- [X] T028 [US3] 实现 card.resolve 及本人来源、本家副本或一级任务投影，按当前权限返回版本和可续步骤，独立活动及帮忙转各自状态查询（`packages/contracts/src/cards.ts`、`cloudfunctions/family/sources/resolve.ts`、`cloudfunctions/family/core/cloudbase.ts`）。
- [X] T029 [US3] 实现 card.resolve 模拟和客户端分步操作号、目标冻结、结果未知先查证、按能力显示左右双按钮与单按钮满宽，接入 T017 保存和按类型切换的操作栏，未接通动作保持不可执行（`apps/miniprogram/src/services/chat/actions.ts`、`apps/miniprogram/src/services/mock/source.ts`、`apps/miniprogram/src/components/CardActions.tsx`）。依据 [data-model.md](data-model.md) `ActionStep.cardId`、`ActionStep.step`、`ActionStep.operationId`、`ActionStep.targetRef`、`ActionStep.baseVersion`、`ActionStep.status`、`ActionStep.resultRef`、`ActionStep.lastCode`、`ChatCard.bindings.sourceId`、`ChatCard.bindings.revision`、`ChatCard.bindings.copyId`、`ChatCard.bindings.taskId`。
- [X] T030 [US3] 对接 004 US6 的 class.preview、activate、cancel，先核对公共内容，再主动分享。允许跳过自用或复用来源，重发取胜出引用。连接原卡和 004 T017 回看入口（`apps/miniprogram/src/services/chat/list.ts`、`apps/miniprogram/src/components/CardActions.tsx`）。依据 [data-model.md](data-model.md) `ChatCard.bindings.publicationId`。
- [X] T031 [US3] 对接 004 US1 的活动预览和发布，明确组织目标，ready 前禁止邀请，退出预览保留日程，继续邀请复用原活动。接通原卡按钮和我的活动（`apps/miniprogram/src/services/chat/invitation.ts`、`apps/miniprogram/src/components/CardActions.tsx`）。依据 [data-model.md](data-model.md) `ChatCard.bindings.activityId`。
- [X] T032 [US3] 对接 003 的任务选择、help.prepare、activate 与状态恢复，核对接送时刻和有效期，响应后待家人核实，缺通道保留自用（`apps/miniprogram/src/services/chat/help.ts`）。依据 [data-model.md](data-model.md) `ChatCard.bindings.requestId`。
- [X] T033 [US3] 装配三种对外动作和已有记录入口，检查每步范围与返回状态，区分发布和送达。在各自未开放时禁用真实操作，用适配替身独立重跑 T026–T027，真实联调另验（`apps/miniprogram/src/components/ChatCard.tsx`、`apps/miniprogram/src/pages/notice/index.tsx`）。

## Phase 6: User Story 4 · 语音、图片和文字接着用 (P1)

单图入口已按追加需求先行联调，见[截图实测](quickstart.md)。下列任务仍按多图、语音及完整验收范围计数。

**目标**　混合输入能改原卡，拒绝权限、取消或缺额度仍可继续。　FR-002、FR-005、FR-015、FR-016、FR-017、FR-018 · SC-003、SC-006

**独立验收**　两张重叠截图后说“改成七点五十”再加私人备注。手改不被迟到结果覆盖，取消上传和清理失败可恢复。

### 回归先行

- [X] T034 [P] [US4] 先覆盖多图乱序、语音取消与纠错、粘贴不可用、发送前移除、跨身份迟到、部分失败仅重试缺失片段（`tests/chat-to-cards/media.test.ts`）。
- [X] T035 [P] [US4] 先验证 upload.prepare 旧空请求、上传归属、伪造格式、超预算、重复识别、清理失败重扫与敏感日志（`tests/integration/chat-media.test.ts`）。

### 实现与验证

- [X] T036 [US4] 扩展媒体登记、一次消费与请求大小校验，绑定片段并先查防重状态，所有出口释放登记，维护扫描可恢复（`packages/contracts/src/chat.ts`、`cloudfunctions/maintenance/uploads.ts`、`cloudfunctions/parse-notice/index.ts`）。依据 [data-model.md](data-model.md) `Upload.uploadId`、`Upload.mediaKind`、`Upload.partId`、`Upload.actorId`、`Upload.due`。
- [X] T037 [P] [US4] 复用图片读取校验及混元接口，验证 JPEG/PNG、实际字节和本图证据，图片不能豁免其他片段的文字校验（`cloudfunctions/parse-notice/image.ts`）。
- [X] T038 [P] [US4] 在服务端受控接入 SentenceRecognition，核对 MP3 可解码时长与字节，禁自动重试，权限或预算未核实则关闭并提供文字降级（`cloudfunctions/parse-notice/voice.ts`、`cloudfunctions/parse-notice/package.json`、`scripts/build-function.mjs`、`pnpm-lock.yaml`）。
- [X] T039 [P] [US4] 管理应用临时文件、上传前压缩、请求体预检、取消失效和前台清理队列，禁止读取远程链接或删除用户相册原件（`apps/miniprogram/src/services/chat/media.ts`、`apps/miniprogram/src/services/chat/cleanup.ts`）。
- [X] T040 [US4] 注册 chat.transcribe 与图像 chat.interpret，逐图处理，合并同轮文字与转写一次分析，按输入顺序合并。结果未取回先查状态，重试须明示耗额（`cloudfunctions/parse-notice/index.ts`、`apps/miniprogram/src/services/chat/adapter.ts`、`apps/miniprogram/src/services/chat/turn.ts`）。
- [X] T041 [US4] 接入本轮图片缩略图、隐私提示、主动粘图及相册退路、按住录音、取消与可纠正转写。权限拒绝不丢未发文字，重跑 T034–T035（`apps/miniprogram/src/components/ChatComposer.tsx`、`apps/miniprogram/src/pages/notice/index.tsx`）。
- [ ] T042 [US4] 分别核实测试环境额度、运行角色、供应商留存和日志脱敏，验证关停和手填。按调研用虚构请求记录各通道用量、耗时和可核实费用，禁止开通新付费服务（`specs/005-chat-to-cards/quickstart.md`）。
- [ ] T043 [US4] 在 iOS、Android 按 SC-003 验证四种输入各五组及四类故障各三次。分列真机粘贴、相册、录音、识别与 SC-006 附件清理证据，不支持粘贴时实测相册退路，未实测项单列（`specs/005-chat-to-cards/quickstart.md`）。

## Phase 7: User Story 6 · 恢复最近整理并隔离其他人 (P2)

**目标**　仅允许本人恢复最小摘要，删除、过期和切换清空无权内容。　FR-006、FR-014、FR-015、FR-016、FR-017、FR-018 · SC-006

**独立验收**　同设备换号、换家和移除重入，删除或过期后回放慢响应均不复活。原日程与业务入口仍可访问。

### 回归先行

- [X] T044 [P] [US6] 先覆盖同账号两家、同家不同账号、失权再入、设备时钟异常、空间不足、到期、删除及迟到回写（`tests/chat-to-cards/history.test.ts`）。
- [X] T045 [P] [US6] 先覆盖长卡滚动锚点、键盘顶起、查看改动、回到最新、删除后重开与新会话引用清空（`tests/chat-to-cards/reader.test.ts`）。

### 实现与验证

- [X] T046 [US6] 实现按本人、家庭及代次分区的最小记录、草稿白名单、过期校时清扫、容量错误与删除令牌，禁止缓存附件、回复名单和公开凭据（`apps/miniprogram/src/services/chat/history.ts`）。依据 [data-model.md](data-model.md) `RecentCard.schemaVersion`、`RecentCard.scope`、`RecentCard.conversationId`、`RecentCard.cardId`、`RecentCard.kind`、`RecentCard.updatedAt`、`RecentCard.expiresAt`、`RecentCard.bindings`、`RecentCard.draft`、`RecentCard.title`、`RecentCard.date`、`RecentCard.steps`。
- [X] T047 [US6] 在启动、回前台、读写与跨期时清理。恢复前验会话和业务对象，查明未知步骤，已保存卡按引用重取，断开智能整理仍可编辑手填（`apps/miniprogram/src/services/chat/restore.ts`、`apps/miniprogram/src/app.tsx`）。
- [X] T048 [US6] 加入最近整理、继续编辑、新对话、删除影响说明和业务菜单。实现焦点、读屏、滚动定位与键盘安全区，重跑 T044–T045（`apps/miniprogram/src/pages/notice/recent.tsx`、`apps/miniprogram/src/app.config.ts`、`apps/miniprogram/src/pages/notice/index.tsx`）。
- [ ] T049 [US6] 按 SC-006 核验临界时间、跨身份、删除与业务独立性，记录十人找回耗时和解释删除影响的结果（`specs/005-chat-to-cards/quickstart.md`）。

## Phase 8: User Story 5 · 回到原卡，按权限查看进度和变更 (P2)

**目标**　从当前业务状态回答人数、领取与帮忙问题，确认变更前列明影响。　FR-003、FR-007、FR-010、FR-011、FR-012、FR-013、FR-016、FR-017 · SC-004、SC-005

**独立验收**　预置两份报名四人一家，改期后零人有效、两份待确认。失联时显示未知。接送从 16:30 改为 17:00 后旧帮手不可继续。

### 回归先行

- [X] T050 [P] [US5] 先验证四类查询、只刷新不重解析、越权隐藏、退网不报零、截止和取消不保留失效操作（`tests/chat-to-cards/queries.test.ts`）。
- [X] T051 [P] [US5] 先覆盖同一来源新版重发、确认前无写入、本家时间独立、两台设备确认、交接失效与撤销后拒绝（`tests/integration/chat-change.test.ts`）。

### 实现与验证

- [X] T052 [US5] 将明确提问路由到 schedule.list、class.publications、class.claims、activity.open、activity.summary 或 help.status，结果不送模型，原卡按当前角色重新投影（`apps/miniprogram/src/services/chat/query.ts`）。
- [X] T053 [US5] 接入 004 US5 与 002 共用的 preparation.changePreview、confirmChange，分开仅我家与更正重发。只给已授权接收家庭差异入口，保持首次领取归属。自用变更按本家提案提交，新版发布复用 sourceId 和原公开行键（`apps/miniprogram/src/services/chat/change.ts`）。
- [X] T054 [US5] 对接 activity.changePreview、confirmChange、cancel 和 003 核实、收回、授权终止。显示改期重确认与关键交接将失效，确认后重读（`apps/miniprogram/src/services/chat/management.ts`）。
- [X] T055 [US5] 按授权状态展示查看日程、查看领取、查看响应、继续邀请或已结束，原卡与详情同权，清空失效名单并重跑 T050–T051（`apps/miniprogram/src/components/CardStatus.tsx`、`apps/miniprogram/src/pages/notice/index.tsx`）。
- [ ] T056 [US5] 按 SC-005 仅创建者查私人原卡，其他四类身份查分享详情并验证私卡被拒。对照问答和跨群更正，另验 003 接送改时、收回与旧说明失效。逐项留证，真实交接未通则保留未验（`specs/005-chat-to-cards/quickstart.md`）。

## Phase 9: Polish · 联调与收尾

**目的**　完成跨故事回归，分开记录模拟、云端、真机和试用。

- [X] T057 [P] 检查小程序真实包无模拟入口、服务端依赖与秘密，旧微信 AI 独立分包、核对页和新路由可共存（`scripts/check-weapp.mjs`）。
- [X] T058 [P] 对微信 AI 冷热重开、乱序接力、展开、重发、打卡、切家和状态查询计数，验证已解析材料不再送模型（`tests/integration/chat-legacy.test.ts`）。
- [X] T059 按指南跑类型、全量测试、云函数及两套小程序构建，检查新增文件实际收集。关闭各通道验证旧入口、状态核对与授权撤销（`specs/005-chat-to-cards/quickstart.md`）。
- [ ] T060 仅在已授权的独立测试云核对函数构建、配置和版本，按指南用虚构数据核验文字识别、家庭补漏、首次保存、跨端重开与旧 AI 接力。记录首卡和整体 P50/P95，按 SC-001 完成十位新用户试用（`specs/005-chat-to-cards/quickstart.md`）。
- [ ] T061 按 SC-004 实测四种动作共 80 次重放及一次结果未明核对，关联 004 并发证据，分别记录三方能力阻塞。逐项核实无错报、重复、越权和额外解析（`specs/005-chat-to-cards/quickstart.md`）。
- [ ] T062 按 SC-006 在 320、375、430 宽度各测常规与放大字号，记录长内容、键盘、录音取消、读屏、打卡位置与连续操作结果（`specs/005-chat-to-cards/quickstart.md`）。
- [X] T063 汇总 SC-001 至 SC-006 实际证据、未验项和退路，清理本轮虚构数据并恢复构建模式，按勾选同步进度（`README.md`、`specs/implementation-order.md`、`specs/005-chat-to-cards/quickstart.md`）。

## 依赖与执行顺序

- T001–T002 → T003–T008 → US1 T009–T019。之后 US2 T020–T024 → US3 T026–T029 完成原卡路由，T025 单独记录真实盲测。
- US3 的 T030、T031、T032 各自接 004 T017、004 T024、003 第 8 轮。先按契约写适配和禁用态，具备对应接口后逐条联接，T033 整合。004 不等待 T033。未经联验不得打开真实动作。
- US4 T034–T043 依赖 US1 的发送队列和 T023 合并规则。US6 T044–T049 依赖 T029 的步骤恢复，二者无需等待活动服务。共享页面、应用路由及构建脚本依次编辑。
- US5 T050–T056 使用已保存卡或夹具。T050、T051 先写回归，清单分支 T053 不依赖活动查询 T052。T052 读取 004 T014、T029、T052 的当前结果，T053 接 004 T041–T046，T054 接 004 T035–T038 和 003 T022、T027–T030。T056 在真实目标接通后联验。
- T057–T063 汇总跨故事证据。T060 的文字和 T062 的页面检查可在入口可用后先验，T061 须覆盖四类真实动作。对共同场景引用 004 的实测记录并检查 005 原卡结果。

## 逐故事并行示例

各行第四列可同时编写，须在执行该故事前完成共用基础。用预置数据独测，真实跨端验证按总表串联。

| 故事 | 任务范围 | 项数 | 可并行回归 |
| --- | --- | ---: | --- |
| US1 | T009–T019 | 11 | T009、T010、T011 |
| US2 | T020–T025 | 6 | T020、T021 |
| US3 | T026–T033 | 8 | T026、T027 |
| US4 | T034–T043 | 10 | T034、T035 |
| US6 | T044–T049 | 6 | T044、T045 |
| US5 | T050–T056 | 7 | T050、T051 |

## 实施策略

**最小交付**　T001–T019。用同一张春游卡完成文字发送、补漏、手改、更正、加入、一级分工和子项打卡。先核对本地路径，再按 T060 的条件记录真实识别和试用。

**增量交付**　先补多卡判断及已有安排恢复，再逐步开放输入、历史、清单、邀请和临时帮忙。按 [quickstart.md](quickstart.md) 独立验证各通道，失败保留文字、手填和旧卡。仅用虚构数据，不开通付费能力，不操作生产。
