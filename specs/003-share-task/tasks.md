---
description: "003 · 单项任务分享与临时交接 开发任务"
---

# Tasks: 003 · 单项任务分享与临时交接

**输入**　[规格](spec.md) · [方案](plan.md) · [数据模型](data-model.md) · [接口](contracts/handoff.md) · [调研](research.md) · [验收](quickstart.md) · [样例](contracts/cases.json)

**前置条件**　先有 001 T001–T012 与 002 的分工契约 T003。使用模拟时钟和预置任务完成本地阶段。

## 格式与路径

实现路径从仓库根目录起算，文档链接相对当前文件。任务号在本文件内唯一，跨清单须带需求编号。
先做「基础」，再按故事完成「回归」「本地」，全部模拟流程可用后再做「云端」与「收尾」。具体顺序见[三份清单总表](../implementation-order.md)。
同一阶段连续的 [P] 任务可在前序满足后并行。按宪法对领取和权限先写回归用例，确认能暴露缺失行为，再接入实现。
本地验收使用样例与替身，云端验收按 quickstart.md 记录实际结果。每个勾只表示该行已完成，不能用模拟结果替代真机结论。

## Phase 1: Setup · 环境准备

**目的**　先有 001 T001–T012 与 002 的分工契约 T003。使用模拟时钟和预置任务完成本地阶段。

- [X] T001 基础 · 在 `packages/contracts/src/handoff.ts` 中扩展 001 命令总线，分开本家核实、通用卡片与指定帮手视图，定义权限错误及状态查询。
- [X] T002 基础 · 在 `apps/miniprogram/src/pages/help/routes.ts` 中配置预览、响应、核实、办理四个入口与仅含随机引用的分享落地路径，接入 001 页面路由。

## Phase 2: Foundational · 共享基础

**目的**　先统一数据类型、服务边界和模拟入口，完成后再开展用户故事。

- [X] T003 [P] 基础 · 在 `cloudfunctions/family/handoff/task-link.ts` 中约定原任务指针与内容变更的代次校验，复用 001 完成操作和 002 临时事件端口。依据 [data-model.md](data-model.md) `tasks.handoffId`、`tasks.assignmentVersion`、`tasks.detailsVersion`、`tasks.temporary`、`tasks.assignmentState`。
- [X] T004 [P] 基础 · 在 `apps/miniprogram/src/services/mock/handoff.ts` 中建立奶奶、爸爸、妈妈、舅舅和陌生响应者的隔离上下文，按 `contracts/cases.json` 固定时钟与版本。
- [X] T005 基础 · 在 `cloudfunctions/family/handoff/guards.ts` 中实现调用者、角色、任务归属、有效成员代次和截止时间的共用校验，提供按角色白名单及无权时通用返回。

## Phase 3: User Story 1 - 把一件事发给别人 (Priority: P1)

**目标**　任何已加入成员都能从原任务安全发卡，发卡前后责任不变。

**独立验收**　由未负责这项任务的爸爸从任务详情预览、取消、转发，外部只见通用摘要。16:00 尚无人接 16:30 任务时仍显示奶奶负责。

**依赖**　使用已分工的虚构任务，无需先做真实领取。

**覆盖**　FR-001、FR-002、FR-003 · SC-001、SC-003 · 8 项

### 授权与去重回归

- [X] T006 [US1] 回归 · 在 `tests/integration/handoff/privacy.test.ts` 中先覆盖未加入、已移除、外部冒用、非负责人主动发卡、跨用途引用、转发与公开字段泄露。

### 本地实现

- [X] T007 [P] [US1] 本地 · 在 `cloudfunctions/family/handoff/request.ts` 中定义请求状态、唯一活跃任务约束及响应和办理截止校验，按本地日历计算提醒阈值。依据 [data-model.md](data-model.md) `help_requests.requestId`、`help_requests.familyId`、`help_requests.taskId`、`help_requests.creatorMemberId`、`help_requests.creatorGeneration`、`help_requests.priorCaregiverId`、`help_requests.detailsVersion`、`help_requests.kind`、`help_requests.taskAt`、`help_requests.respondUntil`、`help_requests.accessUntil`、`help_requests.state`、`help_requests.winnerResponseId`、`help_requests.closeReason`、`help_requests.version`。
- [X] T008 [P] [US1] 本地 · 在 `cloudfunctions/family/handoff/links.ts` 中实现随机引用与用途隔离的入口索引，保证重发定位同一请求且不续期。依据 [data-model.md](data-model.md) `help_links.refDigest`、`help_links.requestId`、`help_links.expiresAt`、`help_links.version`。
- [X] T009 [P] [US1] 本地 · 在 `cloudfunctions/family/handoff/instructions.ts` 中独立定义核对后说明的访问和清理条件，拒绝复制家庭对象。依据 [data-model.md](data-model.md) `help_instructions.requestId`、`help_instructions.checkedText`、`help_instructions.detailsVersion`、`help_instructions.purgeAt`、`help_instructions.version`。
- [X] T010 [US1] 本地 · 在 `apps/miniprogram/src/pages/help/preview.tsx` 中为任务详情接入请人帮忙，展示两类预览与缺失字段，使用安全标题、封面和可取消的模拟分享。
- [X] T011 [US1] 本地 · 在 `apps/miniprogram/src/pages/help/open.tsx` 中渲染通用收卡页、无效入口和原负责人提示，在本家任务行接入临近 30 分钟无人接手提示。

### 云端实现与接入

- [X] T012 [US1] 云端 · 在 `cloudfunctions/family/handoff/publish.ts` 中实现 help.prepare、help.activate、help.open，校验草案版本，注册本阶段接口，只复用内容相同且仍待接手的请求，拒绝复用已接手请求，区分分享尝试和响应。
- [ ] T013 [US1] 云端 · 在 `apps/miniprogram/src/services/help-share.ts` 中接入微信主动分享、菜单安全回退及未激活重试，核查 iOS 和 Android 真机卡片无默认截图及私有信息。

**检查点**　逐一核实原任务责任、对外可见字段和授权有效期。

## Phase 4: User Story 2 - 确认具体接手人 (Priority: P1)

**目标**　响应人和核实家人分别操作，每次只产生一位接手人。

**独立验收**　舅舅和另一同名人同时响应，两位家人并发确认。只有一人可见说明。改用爸爸接手只更新原任务，原提醒停止。身份变化后原编号失效，须重新响应、核实。

**依赖**　依赖 US1 请求和摘要，可预置已激活请求。

**覆盖**　FR-004、FR-005、FR-006 · SC-002、SC-003 · 9 项

### 授权与去重回归

- [X] T014 [US2] 回归 · 在 `tests/integration/handoff/confirm.test.ts` 中先验证自我确认、未经核实的响应、转发者越权、双人并发确认、同号重放及样例 20–22 的身份变化和旧响应失效，断网后仅一人获权。

### 本地实现

- [X] T015 [P] [US2] 本地 · 在 `cloudfunctions/family/handoff/responses.ts` 中定义本人响应、拒绝、撤回和独立核对编号，保存服务端身份快照，隔离响应者并保留参与历史，身份变化后换号重新核实。依据 [data-model.md](data-model.md) `help_responses.requestId`、`help_responses.actorId`、`help_responses.responseId`、`help_responses.displayAlias`、`help_responses.matchCode`、`help_responses.state`、`help_responses.respondedAt`、`help_responses.respondentRole`、`help_responses.membershipGeneration`、`help_responses.version`。
- [X] T016 [P] [US2] 本地 · 在 `cloudfunctions/family/handoff/grants.ts` 中定义指定外部账号与任务的单次授权及有效性检查，不向家庭名单写入帮手。依据 [data-model.md](data-model.md) `help_grants.requestId`、`help_grants.responseId`、`help_grants.actorId`、`help_grants.taskId`、`help_grants.detailsVersion`、`help_grants.expiresAt`、`help_grants.state`、`help_grants.version`。
- [X] T017 [US2] 本地 · 在 `apps/miniprogram/src/pages/help/respond.tsx` 中接入“我能帮忙”、拒绝、本人核对编号、撤回与等家人确认，保留原负责人和提醒。
- [X] T018 [US2] 本地 · 在 `apps/miniprogram/src/pages/help/review.tsx` 中构建可核实家人的名单页，隐藏失效响应，变更后提示重新核实，核对具体人、拒绝或确认，禁止自我确认和按昵称自动匹配。
- [X] T019 [US2] 本地 · 在 `apps/miniprogram/src/pages/help/detail.tsx` 中按接手身份路由至原任务或仅本次说明，离线或切后台即清空，遮蔽非本人详情。

### 云端实现与接入

- [X] T020 [US2] 云端 · 在 `cloudfunctions/family/handoff/respond.ts` 中实现 help.respond、help.withdraw、help.review、help.reject，事务核对身份类型、成员代次和请求状态，限制查看范围。
- [X] T021 [US2] 云端 · 在 `cloudfunctions/family/handoff/confirm.ts` 中实现 help.confirm 的原子选择，复核当前身份与响应快照、响应版本和新核对结果，联写胜者、原任务、原提醒、授权、家庭版本和回执，支持本家与外部两条路径。
- [X] T022 [US2] 云端 · 在 `cloudfunctions/family/handoff/detail.ts` 中实现 help.detail、help.status 与每次请求复核，增量注册本阶段接口并通过 `apps/miniprogram/src/services/handoff.ts` 接入真实响应、核实与详情页面，未知结果按原操作号查证。

**检查点**　逐一核实原任务责任、对外可见字段和授权有效期。

## Phase 5: User Story 3 - 完成或及时收回 (Priority: P1)

**目标**　回报只完成一次。撤销或变化时阻断旧授权并恢复明确责任。

**独立验收**　预置已接手任务，同时回报与勾选再撤销。换一条任务模拟退出、过期、改派、改址或移除发起人，旧页不能再读写，未落实时提示重新安排。再次换人先收回再发新卡，旧回报不影响新责任。

**依赖**　依赖 US2 授权结构，预置本人有效授权即可验收。

**覆盖**　FR-007、FR-008 · SC-003、SC-004 · 8 项

### 授权与去重回归

- [X] T023 [US3] 回归 · 在 `tests/integration/handoff/close.test.ts` 中先覆盖越权回报、终态旧链接、家人打卡与帮手回报竞争、撤销后重放、移除发起人及样例 18、23–25 的二次交接和旧请求竞争。

### 本地实现

- [X] T024 [P] [US3] 本地 · 在 `cloudfunctions/family/handoff/transitions.ts` 中按状态表处理结束、撤销、退出、超时和关键字段变更，区分未接手、已接手和本家接手后发起人离家，模拟收回后另发新卡及待重新安排状态。
- [X] T025 [P] [US3] 本地 · 在 `apps/miniprogram/src/components/HandoffStatus.tsx` 中实现等回应、待核实、已临时接手、待重新安排和已结束的原行反馈，保留已有新安排。
- [X] T026 [US3] 本地 · 在 `apps/miniprogram/src/pages/help/result.tsx` 中为本家与接手页接入回报、退出、收回及离线恢复，提示收回后果，结果未知先查状态，成功后提供主动重发新卡入口，处理并发完成、旧响应和重新安排提示。

### 云端实现与接入

- [X] T027 [US3] 云端 · 在 `cloudfunctions/family/handoff/close.ts` 中实现 help.complete、help.quit、help.revoke，复用 task.setDone 的单次完成逻辑，按当前请求和任务版本终止授权，防止旧操作覆盖新交接，通知 002 处理临时证据。
- [X] T028 [US3] 云端 · 在 `cloudfunctions/family/handoff/invalidate.ts` 中接入 001 修改时间地点、孩子、说明、成员加入或移除及撤销打卡事件，按绑定身份失效规则保留有效家内接手，读写即时判断到期，不复活旧权限。
- [X] T029 [US3] 云端 · 在 `cloudfunctions/maintenance/handoff.ts` 中接入 001 后台清理，分批处理到期请求和私密说明、核对号与称呼，支持中断恢复。
- [X] T030 [US3] 云端 · 在 `cloudfunctions/family/handoff/register.ts` 中注册并联调全部交接命令与内部事件，核对停用新增请求时仍可处理在途任务，断开定时器仍拒绝旧卡。

**检查点**　逐一核实原任务责任、对外可见字段和授权有效期。

## Phase 6: Polish · 联调与验收

**目的**　在各故事联通后核对跨模块行为、生产配置与验收结果。

- [X] T031 收尾 · 在 `apps/miniprogram/src/services/handoff.ts` 中核对真实入口前台刷新、载入代次、旧缓存清理、无通知时状态查询及敏感日志隔离。
- [ ] T032 收尾 · 在 `specs/003-share-task/quickstart.md` 中执行 test:share-task 及集成脚本，记录 25 组结果、SC-001 至 SC-004 试用与并发数据、未验证项，清理虚构任务。

## 依赖与执行顺序

```text
001 任务与 002 分工接口 → 准备 → 共享基础 → US1 发卡 → US2 确认 → US3 结束 → 收尾
```

图中依赖按本地、云端两轮分别应用。云端实现还依赖本故事的本地版本。接口替身只用于独立验证。

## 每个故事的并行示例

| 故事 | 起点 | 可同时执行 | 独立文件 |
| --- | --- | --- | --- |
| US1 | T006 后 | T007、T008、T009 | request.ts、links.ts、instructions.ts |
| US2 | T014 后 | T015、T016 | responses.ts、grants.ts |
| US3 | T023 后 | T024、T025 | transitions.ts、HandoffStatus.tsx |

## 实施策略

先验证发卡不转移责任，再确认具体人，最后覆盖退出、完成和撤销。
云端接入依赖 001 的任务与提醒以及 002 的临时事件接口。受限入口未接好之前只使用模拟卡。

共 32 项，含 9 项可并行任务。
