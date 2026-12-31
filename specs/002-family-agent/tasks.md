---
description: "002 · 小橘子家庭 Agent 开发任务"
---

# Tasks: 002 · 小橘子家庭 Agent

> 第 7 轮增补 T033–T056。T031–T032 保留原编号与第 9 轮排期。新增[准备与天气契约](contracts/preparation.md)。已完成 52/56 项。第 7、7A 轮各验收 7/8 项，见[实测记录](quickstart.md#第-7-及-7a-轮实测)。
>
> T030 和 T040 已接入并通过本地回归。T030 待两个微信账号实测移除、同名重建和旧页拒绝。T040 本地完成。真实跨家庭领取与接力仍归 001 T041–T042、T055、T075。

**输入**　[规格](spec.md) · [方案](plan.md) · [数据模型](data-model.md) · [接口](contracts/family-agent.md) · [调研](research.md) · [验收](quickstart.md) · [样例](contracts/decision-cases.json)

**前置条件**　先完成 001 T001–T011 与任务类型 T012，复用工作区和事务端口。无需先开通模型。

## 格式与路径

实现路径从仓库根目录起算，文档链接相对当前文件。任务号在本文件内唯一，跨清单须带需求编号。
先做「基础」，再按故事完成「回归」「本地」，全部模拟流程可用后再做「云端」与「收尾」。具体顺序见[三份清单总表](../implementation-order.md)。
同一阶段连续的 [P] 任务可在前序满足后并行。按宪法对领取和权限先写回归用例，确认能暴露缺失行为，再接入实现。
本地验收使用样例与替身，云端验收按 quickstart.md 记录实际结果。每个勾只表示该行已完成，不能用模拟结果替代真机结论。

## Phase 1: Setup · 环境准备

**目的**　先完成 001 T001–T011 与任务类型 T012，复用工作区和事务端口。无需先开通模型。

- [X] T001 基础 · 在 `packages/family-agent/package.json` 中接入 001 的 pnpm 工作区和严格 TypeScript，更新 `pnpm-lock.yaml`，配置仅服务端使用的决策包、Vitest 与独立构建。
- [X] T002 基础 · 在 `packages/family-agent/src/fixtures.ts` 中为本地测试加载 `contracts/decision-cases.json` 的默认值与 16 组输入，固定家庭时区和时钟，禁止测试身份进入小程序正式包。

## Phase 2: Foundational · 共享基础

**目的**　先统一数据类型、服务边界和模拟入口，完成后再开展用户故事。

- [X] T003 [P] 基础 · 在 `packages/contracts/src/agent.ts` 中定义决策结果、可见原因码与推荐权限，区分计划人、实际负责人和交接版本，扩展 001 任务契约。依据 [data-model.md](data-model.md) `tasks.plannedCaregiverId`、`tasks.responsibleCaregiverId`、`tasks.assignmentState`、`tasks.assignmentSource`、`tasks.assignmentVersion`、`tasks.manualLock`、`tasks.temporary`、`tasks.handoffId`。
- [X] T004 [P] 基础 · 在 `packages/family-agent/src/scope.ts` 中统一构建匹配范围、家庭日历、接送区别、时间精度与冲突区间，多孩不明确时返回待核对。依据 [data-model.md](data-model.md) `scope.familyId`、`scope.childId`、`scope.taskKind`、`scope.dayKind`、`scope.timeBand`。
- [X] T005 [P] 基础 · 在 `packages/family-agent/src/controls.ts` 中定义家庭开关、版本与代次，接入家庭事务端口并支持按家庭独立关闭自动分工。依据 [data-model.md](data-model.md) `agent_controls.familyId`、`agent_controls.revision`、`agent_controls.epoch`、`agent_controls.learningPaused`、`agent_controls.autoEnabled`、`agent_controls.timezone`。
- [X] T006 基础 · 在 `cloudfunctions/family/agent/receipts.ts` 中通过 001 的事务接口实现操作回执存取，同号参数冲突拒绝、结果未知按号查、过期后仍按业务键去重。依据 [data-model.md](data-model.md) `command_receipts.familyId`、`command_receipts.actorId`、`command_receipts.operationId`、`command_receipts.command`、`command_receipts.targetId`、`command_receipts.payloadDigest`、`command_receipts.outcomeCode`、`command_receipts.expiresAt`。
- [X] T007 基础 · 在 `apps/miniprogram/src/services/mock/agent.ts` 中提供纯模拟预览、分工、解释与纠错回包，按本家场景切换，保持决策包不在小程序运行。

## Phase 3: User Story 1 - 从上次分工学到下次怎么帮忙 (Priority: P1)

**目标**　根据本家已确认的同类安排，在下次任务中给出可解释人选。

**独立验收**　分别用零次、一次、三次确认的记录重新打开。建议依次为留空、上次选择、连续三次的人选。接与送、两个孩子和两家同名称呼不串用。

**依赖**　依赖共享身份与任务契约，可使用固定时钟和内存数据。

**覆盖**　FR-001、FR-002、FR-003、FR-004 · SC-001、SC-002 · 6 项

### 本地实现

- [X] T008 [P] [US1] 本地 · 在 `packages/family-agent/src/observations.ts` 中实现按任务去重的证据更新、有效期和确认状态，区分首次手选、接送确认、临时、撤销和自动结果。依据 [data-model.md](data-model.md) `agent_observations.familyId`、`agent_observations.taskId`、`agent_observations.scope`、`agent_observations.caregiverId`、`agent_observations.state`、`agent_observations.source`、`agent_observations.observedAt`、`agent_observations.expiresAt`、`agent_observations.epoch`、`agent_observations.scopeEpoch`、`agent_observations.assignmentVersion`。
- [X] T009 [P] [US1] 本地 · 在 `apps/miniprogram/src/components/AgentHint.tsx` 中实现待安排、上次选择、三次确认和“为什么”的短句与无障碍状态，允许忽略，不推断职业与空闲。
- [X] T010 [US1] 本地 · 在 `packages/family-agent/src/history.ts` 中按有效范围及代次筛选后排序最近三次，验证奶奶、爸爸、奶奶不构成三连，代打卡不计数。
- [X] T011 [US1] 本地 · 在 `apps/miniprogram/src/services/agent.ts` 中注入 001 核对、领取、独立新增、副本内新增和详情入口，在预览与保存之间区分建议和生效，模拟切家与重开。

### 云端实现与接入

- [X] T012 [US1] 云端 · 在 `cloudfunctions/family/agent/repository.ts` 中接入决策包。更新 `packages/family-agent/package.json`、`packages/family-agent/src/index.ts`、`cloudfunctions/family/package.json`、根 `package.json` 和 `pnpm-lock.yaml`，保证先构建服务端导出再打包云函数。复用 `cloudfunctions/family/core/cloudbase.ts` 的 orange_schedule、Home.agentRevision 和 ctx.write，建立按家庭与期限的索引，按 ID 复核成员及代次，以同一家庭版本提交证据和任务，限制写冲突重算次数。
- [X] T013 [US1] 云端 · 在 `cloudfunctions/family/agent/history.ts` 中接入 assignment.preview 和 memory.explain，扩展 `cloudfunctions/family/tasks/commands.ts` 既有 assignment.choose 与事务内证据更新，联通 001 两种新增、领取和人工选择，拒绝直接覆盖已确认接送、待重新安排的接送或活跃交接，仅向本家输出必要依据，分工路径不请求模型。

**检查点**　记录决策前提及预期结果，不保存可识别家庭的信息。

## Phase 4: User Story 2 - 让全家在日常安排中少点几次 (Priority: P1)

**目标**　按授权自动填写普通任务，接送只预填到待确认。

**独立验收**　给 A 家开启校服规则，B 家不开启。再模拟奶奶周三无空、手选爸爸、两次领取和接送未确认，不能错误覆盖或宣称已接手。普通改派不发卡，接送交接确认前保留原分工。

**依赖**　复用 US1 的范围匹配与证据，可直接注入三条确认历史。

**覆盖**　FR-005、FR-006、FR-007 · SC-002、SC-003 · 9 项

### 授权与去重回归

- [X] T014 [US2] 回归 · 在 `tests/integration/agent-assignment.test.ts` 中先验证普通换人及清空无需发卡、两种新增重试不重复分工、接送与活跃交接不可绕过，再覆盖未授权、代点接手、跨家、重复领取、并发改派、迟到建议和同名照护人不能产生错误分工。

### 本地实现

- [X] T015 [P] [US2] 本地 · 在 `packages/family-agent/src/policy.ts` 中实现授权模式与有效期校验、同级规则冲突处理、指定人和按习惯分配的优先级。依据 [data-model.md](data-model.md) `agent_policies.scope`、`agent_policies.policyId`、`agent_policies.version`、`agent_policies.mode`、`agent_policies.caregiverId`、`agent_policies.validFrom`、`agent_policies.validUntil`、`agent_policies.epoch`、`agent_policies.scopeEpoch`。
- [X] T016 [P] [US2] 本地 · 在 `packages/family-agent/src/availability.ts` 中实现本人时段记录与冲突判定，排除被移除或已有接送冲突的人，不对外返回原因。依据 [data-model.md](data-model.md) `caregiver_unavailable.familyId`、`caregiver_unavailable.caregiverId`、`caregiver_unavailable.startAt`、`caregiver_unavailable.endAt`、`caregiver_unavailable.version`。
- [X] T017 [US2] 本地 · 在 `packages/family-agent/src/decide.ts` 中组合候选、授权和可用性，返回 none、suggest、assign、propose 或 keep，保护手选、清空、已完成与交接中状态，运行 `pnpm run test:family-agent` 逐项核对 16 组样例。
- [X] T018 [US2] 本地 · 在 `apps/miniprogram/src/pages/family/policy.tsx` 中为管理员提供按孩子、事项和时段授权的设置，为本人提供不可用时间入口，默认建议，支持一键停用。
- [X] T019 [US2] 本地 · 在 `apps/miniprogram/src/components/Assignment.tsx` 中接入任务详情的普通直接换人、清空、已确认接送交接入口、人选解释、撤销、待确认、本人接手和线下确认，模拟仅登记称呼的家人，不替其开启提醒。

### 云端实现与接入

- [X] T020 [US2] 云端 · 在 `cloudfunctions/family/agent/policy.ts` 中实现 policy.set 和 availability.set，限制角色与适用范围，修改时递增家庭版本并使旧预览失效。
- [X] T021 [US2] 云端 · 在 `cloudfunctions/family/agent/assignment.ts` 中为 task.create 与 checklist.claim 首次写入接入正式决策。在 `packages/contracts/src/commands.ts` 扩展 firstAssignment 与 onChange，联通 `cloudfunctions/family/tasks/commands.ts` 和 `cloudfunctions/family/copies/materialize.ts` 的候选预读、事务复核和批内冲突检查，处理 assignment.confirm、assignment.undo 及线下核实，普通改派同步关闭旧提醒，已确认接送换人交给 003，检查活跃请求及分工版本。
- [X] T022 [US2] 云端 · 在 `cloudfunctions/family/agent/register.ts` 中注册预览与写命令，接到 `cloudfunctions/family/core/cloudbase.ts` 和 `cloudfunctions/family/index.ts`，避免重复注册。按实装范围移除 `apps/miniprogram/src/services/cloud.ts` 的预览与策略拦截，保留 help 限制，验证本人授权、版本冲突和 Agent 故障时仍可手填，自动分工默认关闭。

**检查点**　记录决策前提及预期结果，不保存可识别家庭的信息。

## Phase 5: User Story 3 - 一次例外不变成永久习惯 (Priority: P1)

**目标**　家人可解释、纠正、暂停和遗忘，临时代接不形成新惯例。

**独立验收**　模拟舅舅代接、只改本次与更改惯例，清除后重放旧写入请求并重新打开。同名新人不继承记录，既有待办保留，断开 Agent 后可手动分工。

**依赖**　复用 US1 证据和 US2 设置。用模拟交接事件验证，不等待真实分享。

**覆盖**　FR-008、FR-009 · SC-001、SC-003、SC-004 · 8 项

### 授权与去重回归

- [X] T023 [US3] 回归 · 在 `tests/integration/agent-erasure.test.ts` 中先验证本人纠错、非管理者越权、跨家庭读取、清除与延迟写竞争，重放旧事件不得还原记忆。

### 本地实现

- [X] T024 [P] [US3] 本地 · 在 `packages/family-agent/src/forget.ts` 中定义按范围或全家忘记、暂停学习及移除对象的代次变化，生成带截止代次的清理作业。依据 [data-model.md](data-model.md) `cleanup_jobs.jobId`、`cleanup_jobs.scopeRef`、`cleanup_jobs.cutoffEpoch`、`cleanup_jobs.kind`、`cleanup_jobs.cursor`、`cleanup_jobs.attempts`、`cleanup_jobs.nextRunAt`。
- [X] T025 [P] [US3] 本地 · 在 `apps/miniprogram/src/components/ChangeScope.tsx` 中实现默认“只改这次”和管理者确认“以后都这样”的选择，不暗中扩大自动权限。
- [X] T026 [US3] 本地 · 在 `apps/miniprogram/src/pages/family/memory.tsx` 中接入依据查看、本人纠错、停用、遗忘与清除影响说明，清空旧预览并保留既有待办。
- [X] T027 [US3] 本地 · 在 `packages/family-agent/src/temporary.ts` 中定义临时交接对证据的影响，回放舅舅代接、未采纳、临时退出和替人打卡，保持长期规则。

### 云端实现与接入

- [X] T028 [US3] 云端 · 在 `cloudfunctions/family/agent/memory.ts` 中实现 memory.correct、memory.forget、settings.update，接入 001 移除事件和仅内部 handoff.changed，暂停期间不补录，禁止读取旧任务重建。
- [X] T029 [US3] 云端 · 在 `cloudfunctions/maintenance/agent.ts` 中增加过期观察与旧代次分批清理、失败重试和延迟告警，接入 001 调度入口并验证不会误删新记录。
- [ ] T030 [US3] 云端 · 在 `cloudfunctions/family/agent/register.ts` 中注册记忆命令和内部事件，在 `apps/miniprogram/src/services/cloud.ts` 放行已注册的记忆和设置命令，以 003 契约样例联通临时结果及 001 任务状态，用两账号验证同名成员重建、清除后重开和停用回退。

**检查点**　记录决策前提及预期结果，不保存可识别家庭的信息。

## Phase 6: 既有 US1–3 收尾（原编号，第 9 轮执行）

**目的**　在各故事联通后核对跨模块行为、生产配置与验收结果。

- [X] T031 收尾 · 在 `packages/family-agent/src/index.ts` 中核对模块导出与日志边界，确认打卡及解释不访问模型、客户端和分享视图不携带证据。
- [ ] T032 收尾 · 在 `specs/002-family-agent/quickstart.md` 中执行 test:family-agent 与集成脚本，记录 SC-001 至 SC-004 的首选命中、纠错、跨家隔离、100 次暖调用与未验证项。

## Phase 7: User Story 4 - 交一条通知，拿到我家的准备清单 (Priority: P1)

**目标与独立验收**　FR-010–014，SC-005、SC-008。零历史家庭从春游原文进入，保留 07:50 和回执，改一项、删一项，一次加入。检查五类活动、纯回执、A/B 各自领取与忘记偏好。可注入固定家庭和事实，无需天气权限。

### 回归与契约

- [X] T033 [US4] 在 `tests/integration/agent-preparation.test.ts` 先复现多活动混入更正、公开泄露、同卡重领、首次分批中断、旧成员重放与并发采纳，验证拒绝修改私有标记且不增加模型调用。
- [X] T034 [US4] 在 `packages/contracts/src/preparation.ts`、`packages/contracts/src/lists.ts`、`packages/contracts/src/index.ts` 定义分组、预览、来源私有区、采纳与偏好输入输出，保持旧 Notice 和公开列表兼容。按 [data-model.md](data-model.md) `Preparation.anchor`、`Preparation.version`、`Preparation.state`、`Decision.actionKey`、`Decision.phase`、`Decision.state`、`Decision.taskId` 验型。

### 实现与联调

- [X] T035 [P] [US4] 在 `cloudfunctions/parse-notice/index.ts`、`cloudfunctions/parse-notice/notice.ts` 和 `apps/miniprogram/src/services/notice.ts` 接入 notice.parseActivities，限定一次推理，按组校验更正、禁止项和条件线索，保留单组旧路径与截图清理，覆盖错组时间回归。
- [X] T036 [P] [US4] 在 `packages/family-agent/src/preparation.ts` 和 `tests/family-agent/preparation.test.ts` 实现按事实与条件跨场景组合、分阶段补漏、动作去重、偏好替换及原文优先。覆盖五类活动、学校提供、禁止带伞、未见过的场景组合和纯回执，缺依据不新增。
- [X] T037 [US4] 在 `cloudfunctions/family/agent/preparation.ts`、`cloudfunctions/family/agent/memory.ts` 与 `cloudfunctions/family/agent/register.ts` 接通 preview、preference 和遗忘，同时在 `cloudfunctions/family/core/cloudbase.ts` 注册新增命令与输入校验，按 [data-model.md](data-model.md) `Preference.childId`、`Preference.scene`、`Preference.action`、`Preference.epoch`、`Preference.scopeEpoch` 限制权限和范围，拒绝切家、同名重建和旧代次。
- [X] T038 [US4] 在 `cloudfunctions/family/sources/commands.ts`、`cloudfunctions/family/copies/materialize.ts` 与 `cloudfunctions/family/agent/apply.ts` 将作者保留项固化为 home，保护已存私有行，在 `cloudfunctions/family/agent/register.ts` 接入副本 apply、批次恢复和操作回执。用 `packages/contracts/src/public-list.ts` 验证公开投影只含原确认事实。
- [X] T039 [US4] 在 `apps/miniprogram/src/pages/notice/index.tsx`、`apps/miniprogram/src/pages/review/index.tsx`、`apps/miniprogram/src/services/review.ts` 和 `apps/miniprogram/src/services/mock/agent.ts` 接通活动选择、可改可删建议、理由与一次加入，恢复已存选择。固定回放与微信 AI 接力均不重调模型。
- [X] T040 [US4] 在 `apps/miniprogram/src/pages/home/index.tsx`、`apps/miniprogram/src/pages/family/memory.tsx` 和 `apps/miniprogram/src/services/claim.ts` 接入领取后本家可选建议、采纳与偏好管理。验证同源两家独立、未采纳不计数、重领不覆盖，重跑 T033 与 AI 来源回归。

## Phase 8: User Story 5 - 根据活动地天气和集合时间安排出门 (Priority: P1)

**目标与独立验收**　FR-015–018，SC-006–007。注入已校验的春游事实、时长与虚构预报，验证 07:20 出门、06:50 起床、雨衣、早晨外套与二宝接送冲突。真实预报另验，不以固定回放替代。

- [X] T041 [US5] 在 `tests/integration/agent-weather.test.ts` 注入固定时钟和请求替身，覆盖八组预报、错区、缺小时、禁伞、无效指数、限流、切家迟到，检查无详细地址和家人信息外发、无无关调用。
- [X] T042 [US5] 在 `packages/contracts/src/preparation.ts` 扩展私有出行与天气依据类型，按 [data-model.md](data-model.md) `Trip.area`、`Trip.date`、`Trip.minutes`、`Forecast.area`、`Forecast.date`、`Forecast.precision`、`Forecast.updatedAt`、`Forecast.source` 校验，明确缺值和不可用状态。
- [X] T043 [P] [US5] 在 `cloudfunctions/family/agent/tencent-weather.ts` 实现固定域名、服务端密钥、预报类型、按日与按小时映射、穿衣指数和时效验证。按天气契约实现合并、限频、超时与脱敏，默认无 Key 降级。
- [X] T044 [P] [US5] 在 `packages/family-agent/src/departure.ts` 和 `tests/family-agent/departure.test.ts` 实现时长倒推、跨日、已过时间、出发地与目的地、衣着与雨具规则。复用 availability 核对跨孩子冲突，保留手选及接送确认边界。
- [X] T045 [US5] 在 `cloudfunctions/family/agent/preparation.ts` 与 `cloudfunctions/family/index.ts` 注入工具和各功能独立开关，串联验权、天气适用条件、事务外查询、行程与冲突建议和版本复核。支持本地城市及出行默认值随偏好明确保存或清除。无天气时仅返回可执行部分。
- [X] T046 [US5] 在 `apps/miniprogram/src/components/TripPreparation.tsx`、`apps/miniprogram/src/pages/review/index.tsx` 和 `apps/miniprogram/src/pages/task/index.tsx` 接入可跳过的地区与时长填写、来源和时段解释、改派与复查。异步结果不改人工输入，不阻塞原按钮。
- [X] T047 [US5] 在 `apps/miniprogram/src/services/mock/agent.ts` 与 `tests/integration/agent-weather.test.ts` 补齐春游全流程及禁用天气演练。验证只在确认后落建议、B 家不继承 A 家城市、无有效小时数据不写“下午有雨”。
- [ ] T048 [US5] 在 `specs/002-family-agent/quickstart.md` 记录腾讯位置服务实际权限、配额、许可、字段、更新时间和请求耗时。用公开区县与虚构活动对照真实预报。无凭证时保留此项未勾，继续后续离线任务。

## Phase 9: User Story 6 - 活动临近或通知变了，只核对有变化的事 (Priority: P1)

**目标与独立验收**　FR-019–021，SC-009。注入已保存副本和天气替身。依次回放前晚转雨、当天重开、改期、改址、取消和迟到结果。只呈现有效变化，保留手改、进度和他家数据。

- [X] T049 [US6] 在 `tests/integration/agent-followup.test.ts` 先覆盖双端争抢、租约中断、旧预报、重复更正、撤销权限、手改与打卡竞争、交接期间取消、旧提醒和重复采纳。
- [X] T050 [US6] 在 `packages/contracts/src/preparation.ts` 和 `cloudfunctions/family/agent/windows.ts` 实现窗口与变更命令校验、版本与短租约，依据 [data-model.md](data-model.md) `FollowUp.window`、`FollowUp.revision`、`FollowUp.status`、`FollowUp.digest`、`FollowUp.pending` 处理未决项和过期恢复。
- [X] T051 [P] [US6] 在 `packages/family-agent/src/changes.ts` 和 `tests/family-agent/changes.test.ts` 实现活动字段差异、受影响动作、忽略与删除抑制、缺口检测和取消状态，独立验证完成、手改及交接保护。
- [X] T052 [P] [US6] 在 `cloudfunctions/family/agent/check.ts` 与 `cloudfunctions/maintenance/agent.ts` 按授权副本和窗口接入前台复查、预报刷新、版本重验与临时记录清理。验证双端同窗口正常只查一次，失败可恢复，不代订或发送。
- [X] T053 [US6] 在 `cloudfunctions/family/agent/changes.ts`、`cloudfunctions/family/agent/register.ts` 与 `cloudfunctions/family/reminders/commands.ts` 注册 check、changePreview、confirmChange，复用 apply 处理变更。确认后更新本家关联行，失效旧提醒，保护已确认接送与有效交接，取消后停止跟进。
- [X] T054 [US6] 在 `apps/miniprogram/src/pages/home/index.tsx`、`apps/miniprogram/src/pages/task/index.tsx` 和 `apps/miniprogram/src/services/agent.ts` 实现前台窗口检查、原行缺口、追加更正、差异确认和忽略。分离 3 秒刷新与天气查询，模拟重开、取消及手动降级并重跑 T049。

## Phase 10: Polish · 第 7 轮增补验收

- [X] T055 在 `tests/integration/agent-preparation.test.ts` 串联原始通知、微信 AI、公开领取、两家独立补充和活动变化。运行类型检查、全量回归、云函数及小程序构建，核对无密钥、记忆或服务端决策包进入客户端，逐项关闭开关验证人工操作。
- [ ] T056 在 `specs/002-family-agent/quickstart.md` 对照 SC-005–009 记录 5 位家长试用、真实预报、双账号、窄屏与大字号、建议采纳与删除、费用、延迟及未验风险。清理虚构数据，保留相关 001 独立验收结论。

## 依赖与执行顺序

```text
001 共享契约 → 准备 → 共享基础 → US1 记忆 → US2 分工 → US3 纠错 → T031–T032（第 9 轮）
共享基础 → T033–T036 → T037–T040（接 US1–3 云端）→ T041–T047 → T049–T054 → T055
T043、T045、T046 → T048 真实天气，与 US6 离线开发独立
T048 + T055 + 双账号与试用 → T056
```

图中依赖按本地、云端两轮分别应用。云端实现还依赖本故事的本地版本。接口替身只用于独立验证。

## 每个故事的并行示例

| 故事 | 起点 | 可同时执行 | 独立文件 |
| --- | --- | --- | --- |
| US1 | 具备本阶段依赖后 | T008、T009 | observations.ts、AgentHint.tsx |
| US2 | T014 后 | T015、T016 | policy.ts、availability.ts |
| US3 | T023 后 | T024、T025 | forget.ts、ChangeScope.tsx |
| US4 | T034 后 | T035、T036 | notice.ts、preparation.ts |
| US5 | T042 后 | T043、T044 | tencent-weather.ts、departure.ts |
| US6 | T050 后 | T051、T052 | changes.ts、check.ts |

## 实施策略

先用 US1 在模拟任务中解释上次人选，再通过 US2 验证授权边界，补齐 US3 的清除与遗忘。
云端接入依赖 001 的任务、成员及首次领取事务。开放自动模式前先用建议模式回放决策样例。

第 7 轮先做 T012–T013、T020–T022、T028–T030。T033–T036 可独立用替身先跑。春游最小演示做到 T047，随后用 T048 接真实天气。T040 的真实领取与移除验收依赖 001 T041–T042、T055、T075，未齐时先验证模拟数据。T056 不代替 001 T058、T076 的真机提醒与日历验收。

共 56 项，含 15 项可并行任务。
