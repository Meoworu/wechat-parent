---
description: "006 · 家庭身份与成员邀请优化开发任务"
---

# Tasks · 006 家庭身份与成员邀请优化

**输入**　[需求](spec.md) · [方案](plan.md) · [调研](research.md) · [数据模型](data-model.md) · [命令](contracts/commands.md) · [交互](contracts/interface.md) · [验收](quickstart.md)

**进度**　69/74，其中 30 项分为 13 组可并行工作。编号只在 006 内有效，与 [004 和 005 的进度](../implementation-order.md) 分开。实测证据见 quickstart.md。

**执行规则**　路径相对仓库根目录，尚不存在的文件由对应任务创建。先补失败测试，再实现并重跑。每个故事收尾时核对本故事全部验收情景。只勾选已有证据的任务，区分模拟、本地云处理器、独立测试云、真机与试用。未具备条件的实测保留空框，继续无依赖项。标有 [P] 的任务仅在文末列出的同组内并行。

## Phase 1 · 准备

- [X] T001 核对 006 为当前规格，按仓库脚本跑类型检查、家庭日程与家庭集成基线，记录实际版本、计数及既有失败于 `specs/006-family-identity-invites/quickstart.md`。
- [X] T002 在 `tests/family-schedule/identity-fixtures.ts` 准备可复用的虚构家庭、四个账号、旧家庭、旧指定邀请、同名家人和可推进时钟，明确各场景的初始归属及春游进度。
- [X] T003 在 `tests/integration/schedule-fixture.ts` 增加可注入身份、成员代次、锁顺序记录和提交后丢响应的测试能力。保留旧用例，核对 `vitest.config.mts` 与 `package.json` 能收集后续新增测试。

**检查点**　可在不连接云端的情况下重放新旧家庭和中断场景，不把串行事务测试记作真实并发。

## Phase 2 · 公共基础

- [X] T004 [P] 在 `tests/integration/schedule-cloud.test.ts` 先覆盖并发首次建家、切家与入家同时发生、旧成员代次重放和缺失会话，断言最终家庭集合、当前家和锁顺序。
- [X] T005 [P] 在 `tests/family-schedule/runtime.test.ts` 先覆盖旧模拟存储升级、同号换参、账号切换后迟到响应及回执不留明文资料。
- [X] T006 在 `cloudfunctions/family/core/cloudbase.ts`、`cloudfunctions/family/core/sdk.ts` 与 `cloudfunctions/family/invites/commands.ts` 统一首次账号唯一写入、家庭后账号的加锁顺序及锁内重读，接入 family.select、原指定接受和删除，避免整份账号覆盖，重跑 T004。依据 [data-model.md §1、§3](data-model.md#字段索引) 的 `Account.actorId`、`Account.familyIds`、`Account.familyId`、`Membership.familyId`、`Membership.actorId`、`Account.revision`、`Membership.role`、`Membership.state`、`Membership.membershipGeneration`。
- [X] T007 在 `apps/miniprogram/src/services/mock/store.ts` 和 `apps/miniprogram/src/services/mock/runtime.ts` 保留旧模拟数据，统一操作内容摘要和作用域校验，按当前权限恢复结果，重跑 T005。依据 [data-model.md §3](data-model.md#字段索引) 的 `Receipt.operationId`、`Receipt.payloadDigest`、`Receipt.generation`、`Receipt.expiresAt`。
- [X] T008 在 `apps/miniprogram/src/services/session.ts` 与 `apps/miniprogram/src/services/write.ts` 提供页面请求归属校验和操作号复用规则，保留 selectHome 的切家核对。重跑 T004–T005，证明旧页面不能借新会话写入。

**检查点**　原成员读取和现有指定邀请回归通过。后续每个故事按需同步共享契约、云端和模拟端，未接通命令须明确不可用。

## Phase 3 · US1 第一次告诉小橘我是谁（P1，MVP）

**目标**　首次进「我的家庭」可跳过或确认本人称呼，旧用户可补选。覆盖 FR-001、FR-002、FR-003。

**独立验收**　按 A1、A2 用新旧账号分别选爸爸、新建小姨、关闭后重进和旧家补选。首页及卡片直达不被打断。对应 SC-001。

- [X] T009 [P] [US1] 在 `tests/family-schedule/roster.test.ts` 先测 family.identity、family.skipIdentity、caregiver.bindSelf、caregiver.createSelf 的新旧家庭、同名选择、空值和已有绑定优先规则。
- [X] T010 [P] [US1] 在 `tests/integration/schedule-cloud.test.ts` 先测并发绑定与跳过、待接受称呼、冒用他人、版本过期、创建失败回滚及旧任务关联保留。
- [X] T011 [US1] 在 `packages/contracts/src/roster.ts` 和 `packages/contracts/src/membership.ts` 定义身份读写、已有或新增家人绑定及响应。依据 [data-model.md §1](data-model.md#字段索引) 的 `Home.identityPrompt`、`Membership.version`、`Membership.caregiverId`、`Caregiver.caregiverId`、`Caregiver.label`、`Caregiver.memberRef`、`Caregiver.version`。
- [X] T012 [P] [US1] 在 `cloudfunctions/family/roster/identity.ts`、`cloudfunctions/family/roster/commands.ts` 与 `cloudfunctions/family/core/cloudbase.ts` 接通新家提示、跳过、原记录绑定及原子创建并绑定，拒绝已占用和孩子记录，重跑 T010。依据 [data-model.md §1](data-model.md#字段索引) 的 `Home.members`、`Home.roster`、`Home.identityPrompt`、`Home.viewRevision`、`Home.agentRevision`。
- [X] T013 [P] [US1] 在 `apps/miniprogram/src/services/mock/roster.ts` 和 `apps/miniprogram/src/services/mock/schedule.ts` 注册同一契约，区分新建家庭和旧存档，重跑 T009 核对绑定后原分工不变。
- [X] T014 [US1] 扩展 `apps/miniprogram/src/components/SelectionSheet.tsx` 的受控打开和退出回调，在 `apps/miniprogram/src/pages/family/IdentitySheet.tsx` 实现常用称呼、自定义、同名核对和取消，回归已有弹层的遮罩与进退场。
- [X] T015 [US1] 在 `apps/miniprogram/src/pages/family/index.tsx` 接首次身份面板、手动补选、「这是我」及「我 · 管理员」。family.roster 和 family.identity 就绪后才自动打开一次，离线只补记同一作用域的跳过，轮询和选图返回不重开。
- [X] T016 [US1] 在微信开发者工具模拟版验证 A1 和 A2 已有入口，复查不抢焦点、不跳动、不重复解析，记录截图及未接通入口于 `specs/006-family-identity-invites/quickstart.md`。真实入口与首次试用另验。

**检查点**　可单独演示首次设置和跳过，管理员无需邀请自己，未绑定时仍可记事。

## Phase 4 · US2 指定邀请妈妈（P1）

**目标**　通过微信卡关联已有家人，保留分工和进度。覆盖 FR-004、FR-005、FR-006、FR-010、FR-011、FR-013。

**独立验收**　按 B1、B2 预置管理员和有分工的妈妈。指定卡可确认加入，重复接受不多一人，旧指定卡继续可用。对应 SC-002、SC-003。

- [X] T017 [P] [US2] 在 `tests/family-schedule/invite-page.test.ts` 先测指定卡路由、通用封面、确认目标、取消转发、私发提示、旧页面引用失效及旧版开卡兼容。
- [X] T018 [P] [US2] 在 `tests/integration/schedule-cloud.test.ts` 先测 invite.create、invite.open、invite.join、invite.inspect、invite.accept、invite.cancel 的权限、两人争用、迟到取消、同号换参和原有任务不变。
- [X] T019 [US2] 在 `packages/contracts/src/invite.ts` 和 `packages/contracts/src/index.ts` 增加新版开卡、确认及最小返回类型，保留旧指定契约，预留 US5 可选文案，启用前只走默认。依据 [data-model.md §2、§4](data-model.md#字段索引) 的 `Invitation.familyId`、`Invitation.inviteId`、`Invitation.caregiverId`、`Invitation.refDigest`、`Invitation.version`、`Invitation.expiresAt`、`Invitation.state`、`Invitation.intro`。
- [X] T020 [US2] 在 `cloudfunctions/family/invites/join.ts` 提取同一事务内的成员加入、家人绑定、账号追加、代次和扩展通知。保留原家人 ID、分工及未填资料，不替收件人切家。依据 [data-model.md §1–3](data-model.md#字段索引) 的 `Membership.caregiverId`、`Membership.membershipGeneration`、`Caregiver.memberRef`、`Account.familyIds`。
- [X] T021 [US2] 在 `cloudfunctions/family/invites/commands.ts` 接指定卡 invite.manage 与新旧指定邀请共用的锁后验权、有效期检查、受邀人回执和本人重开。创建丢响应时仅原请求可恢复待接受引用。依据 [data-model.md §2–3](data-model.md#字段索引) 的 `Home.pending`、`Invitation.acceptedBy`、`Invitation.acceptedGeneration`、`Receipt.operationId`、`Receipt.payloadDigest`。
- [X] T022 [US2] 在 `apps/miniprogram/src/services/mock/collaboration.ts` 补齐新版指定开卡和加入，保留原有模拟人物与时钟。对照 T018 核对过期、重试、旧卡和仅分工家人。
- [X] T023 [P] [US2] 在 `apps/miniprogram/src/pages/family/invitation.tsx` 与 `apps/miniprogram/src/services/collaboration.ts` 接指定对象预览和原生主动分享，按当前账号、家庭、代次和页面清理引用，取消转发不显示送达。
- [X] T024 [P] [US2] 在 `apps/miniprogram/src/pages/invite/index.tsx` 与 `apps/miniprogram/src/pages/invite/route.ts` 展示目标称呼与共享范围，支持可选昵称、头像和退出。丢响应先用 invite.open 核对，点查看才切家，旧服务不自动降级接受。
- [X] T025 [US2] 在 `apps/miniprogram/src/pages/family/index.tsx` 连接「仅分工」「待接受」「已加入」和管理邀请。创建响应丢失时用 invite.manage 与 family.roster 核对，原号恢复仅限当前有效邀请。保留「添加家人」线下路径，禁止对有效指定目标改名、删除或重复邀请。
- [X] T026 [US2] 重跑 T017–T018，在开发者工具按 B1、B2 核对指定卡、取消与旧链接，用模拟身份验证原分工及打卡。记录在 `specs/006-family-identity-invites/quickstart.md`，旧版对通用卡的拒绝在 T040 复验。

**检查点**　不依赖通用审批即可用现有家人完成指定邀请。未接受前没有家庭日程访问权。

## Phase 5 · US3 爷爷申请，管理员确认（P1）

**目标**　无需预先登记，资料经核对后进入家庭。覆盖 FR-004、FR-007、FR-008、FR-009、FR-010、FR-011、FR-013。

**独立验收**　按 C1–C3、D2 从无爷爷的家庭发卡，分别验证同意、拒绝、撤回、同名冲突和到期。对应 SC-002、SC-003、SC-004。

- [X] T027 [P] [US3] 在 `tests/family-schedule/collaboration.test.ts` 先测通用卡创建、申请、管理、审批、撤回和取消的输入、可见字段、同名决策、空称呼、可选头像以及旧客户端拒绝。
- [X] T028 [P] [US3] 在 `tests/integration/family-access.test.ts` 先测模拟账号并发申请、占用第二张卡、误转、跨家审批、丢回复、重复同意、撤回与批准竞争。
- [X] T029 [P] [US3] 在 `tests/integration/schedule-cloud.test.ts` 先测处理器拒绝伪造申请人、审批前无成员资格、旧命令绕过、时钟边界、清理失败重跑及新旧索引隔离。
- [X] T030 [US3] 在 `packages/contracts/src/invite.ts` 定义 GeneralInvite、管理摘要和详情、收卡状态及审批三种决策，预留可选文案。依据 [data-model.md §2、§4](data-model.md#字段索引) 的 `GeneralInvite.id`、`GeneralInvite.kind`、`GeneralInvite.familyId`、`GeneralInvite.inviteId`、`GeneralInvite.refDigest`、`GeneralInvite.issuerId`、`GeneralInvite.state`、`GeneralInvite.version`、`GeneralInvite.updatedAt`、`GeneralInvite.intro`。
- [X] T031 [US3] 在 `cloudfunctions/family/invites/general.ts` 与 `cloudfunctions/family/core/cloudbase.ts` 实现 invite.createGeneral、invite.manage 和独立引用查找，管理员列表只读有效摘要，详情按归属复核。依据 [data-model.md §2](data-model.md#字段索引) 的 `Home.generalInvites`、`Home.generalInvites[].inviteId`、`Home.generalInvites[].refDigest`、`Home.generalInvites[].version`、`Home.generalInvites[].expiresAt`、`Home.generalInvites[].state`、`Home.generalInvites[].applicantId`。
- [X] T032 [US3] 在 `cloudfunctions/family/invites/general.ts` 与 `cloudfunctions/family/invites/commands.ts` 接 invite.open、invite.apply、invite.withdraw、invite.cancel。两种接受入口共查有效申请占用，旧 inspect 和 accept 不处理通用卡。依据 [data-model.md §2](data-model.md#字段索引) 的 `GeneralInvite.applicantId`、`GeneralInvite.requestedLabel`、`GeneralInvite.displayName`、`GeneralInvite.avatar`、`GeneralInvite.appliedAt`。
- [X] T033 [US3] 在 `cloudfunctions/family/invites/general.ts` 与 `cloudfunctions/family/invites/join.ts` 实现 invite.decide 的拒绝、新建和关联，锁内核对同名、目标版本及有效邀请，清除未采用资料并只为原申请人入家。依据 [data-model.md §2](data-model.md#字段索引) 的 `GeneralInvite.acceptedBy`、`GeneralInvite.acceptedGeneration`、`GeneralInvite.caregiverId`、`GeneralInvite.state`。
- [X] T034 [P] [US3] 在 `cloudfunctions/maintenance/invitations.ts` 和 `cloudfunctions/maintenance/index.ts` 接入到期扫描、事务重读、索引释放和终态资料回收，重跑 T029。依据 [data-model.md §2](data-model.md#字段索引) 的 `GeneralInvite.expiresAt`、`GeneralInvite.due`、`GeneralInvite.endedAt`、`GeneralInvite.applicantMatch`。
- [X] T035 [P] [US3] 在 `apps/miniprogram/src/services/mock/store.ts`、`apps/miniprogram/src/services/mock/collaboration.ts` 和 `apps/miniprogram/src/services/mock/schedule.ts` 接通通用申请、授权、撤回、终态和过期清理，重跑 T027–T028。
- [X] T036 [US3] 在 `apps/miniprogram/src/pages/family/invitation.tsx` 增加独立「邀请家人」核对与发卡，区分指定和通用流程，显示截止时刻，分享前不创建空家人。
- [X] T037 [P] [US3] 在 `apps/miniprogram/src/pages/invite/index.tsx` 增加通用资料填写、预览告知、申请、撤回、到期、重开和批准后主动进入，处理选图失败与切账号。
- [X] T038 [P] [US3] 新增 `apps/miniprogram/src/pages/family/InviteReview.tsx`，实现申请核对、拒绝、新建或关联、同名区分和版本变化重新选择，保护尚未提交的输入。
- [X] T039 [US3] 在 `apps/miniprogram/src/pages/family/index.tsx` 接入管理员待确认数量、邀请列表、取消及详情入口，合并前台刷新，切家或失权后清空旧资料，拒绝迟到回包。
- [X] T040 [US3] 重跑 T027–T029，用模拟身份走 B2、C1–C3、D2，核查审批前无分工和访问、过期重试不复活、原申请人跨会话查询状态，记录于 `specs/006-family-identity-invites/quickstart.md`。

**检查点**　能从空名单完成通用邀请，旧客户端不能绕过审批。未完成的真实双端验证单独跟踪。

## Phase 6 · US4 成员管理与异常恢复（P1）

**目标**　家人维护本人资料，管理员管理称呼、邀请和成员，失权后旧入口不可继续操作。覆盖 FR-003、FR-010、FR-012、FR-013、FR-014。

**独立验收**　按 D1–D3 预置已加入、待确认、仅分工的家人，分别用管理员、成员和另一家庭账号核对删除前后。对应 SC-003 至 SC-006。

- [X] T041 [P] [US4] 在 `tests/family-schedule/avatar.test.ts` 先测 caregiver.profile、caregiver.save、caregiver.avatar 的本人权限、昵称与头像边界、部分更新和清空，兼容旧客户端。
- [X] T042 [P] [US4] 在 `tests/integration/family-access.test.ts` 和 `tests/integration/schedule-cloud.test.ts` 先测模拟与云端 caregiver.remove、member.remove、待接受保护、管理员自删、删除再加入、旧卡重放、跨家写入与提醒、记忆失效。
- [X] T043 [US4] 在 `packages/contracts/src/roster.ts` 增加本人资料更新输入与响应，区分省略、清空和修改。依据 [data-model.md §1](data-model.md#字段索引) 的 `Caregiver.displayName`、`Caregiver.avatar`、`Caregiver.label`、`Caregiver.version`。
- [X] T044 [P] [US4] 在 `cloudfunctions/family/roster/commands.ts` 与 `cloudfunctions/family/invites/commands.ts` 接本人资料和管理员改名权限，删除时锁后重读账号，立刻终止访问并保留原任务进度。依据 [data-model.md §1–3](data-model.md#字段索引) 的 `Membership.state`、`Membership.caregiverId`、`Account.familyId`、`Account.familyIds`。
- [X] T045 [P] [US4] 在 `apps/miniprogram/src/services/mock/roster.ts` 与 `apps/miniprogram/src/services/mock/collaboration.ts` 对齐编辑和删除权限、成员代次、当前家庭恢复、旧卡拒绝和失效清理，重跑 T041–T042。
- [X] T046 [US4] 在 `tests/integration/schedule-cloud.test.ts` 重跑 T042 的处理器用例，核查 `cloudfunctions/maintenance/retire.ts` 清理前失权、清理后改派不被覆盖、旧提醒和记忆不可用。发现差异先复现再修正。
- [X] T047 [US4] 在 `apps/miniprogram/src/pages/family/index.tsx`、`apps/miniprogram/src/pages/family/AvatarEditor.tsx` 和 `apps/miniprogram/src/pages/family/index.scss` 实现本人资料、管理员称呼、分情形删除说明及中断恢复。统一图标、读屏名称和点击范围。
- [X] T048 [US4] 在开发者工具模拟 D1–D3，复查编辑取消、重入、旧页面失权、长称呼、大字、键盘及滚动。将处理器与模拟结果分别记入 `specs/006-family-identity-invites/quickstart.md`。

**检查点**　只有当前有权的账号可以提交。删除前可取消，删除后旧成员不能凭恢复页面或旧回执重获权限。

## Phase 7 · US5 家庭个性化与孩子昵称展示（P1）

**目标**　管理员可设置家庭资料，日程按实际孩子归属展示，邀请内页仅显示本次获准的文字。覆盖 FR-015、FR-016、FR-017、FR-018、FR-019。

**独立验收**　按 E1–E4 预置两个同名家庭、不同孩子数量和两类邀请。核对家名头像、无归属待办、改名、切家和两行文案。对应 SC-007、SC-008。

- [X] T049 [P] [US5] 在 `tests/family-schedule/roster.test.ts` 先测 family.directory、family.profile、family.saveProfile 的旧家默认、同名区分、权限、冲突、取消与恢复默认。
- [X] T050 [P] [US5] 在 `tests/family-schedule/task.test.ts` 与 `tests/chat-to-cards/focus.test.ts` 先测单孩省略、多孩筛选、无归属、重复前缀、已手写昵称、改名、删除及聊天旧快照。
- [X] T051 [P] [US5] 在 `tests/integration/schedule-cloud.test.ts` 先测家庭资料跨家隔离、invite.previewIntro、两类创建和开卡的八种组合、同号换选项、版本失配、失效与旧卡最小返回。
- [X] T052 [P] [US5] 在 `tests/family-schedule/source.test.ts` 和 `tests/chat-to-cards/merge.test.ts` 先测家庭名、昵称、照片在公共清单、对外预览、跨家草稿和日志中的隔离。
- [X] T053 [US5] 在 `packages/contracts/src/roster.ts` 与 `packages/contracts/src/invite.ts` 定义家庭资料、家庭摘要和两行预览命令，接入创建与打开的可选字段。依据 [data-model.md §4](data-model.md#字段索引) 的 `Home.profile`、`Home.profile.name`、`Home.profile.avatar`、`Home.profile.version`、`FamilySummary.familyId`、`FamilySummary.profileVersion`、`FamilySummary.name`、`FamilySummary.avatar`、`FamilySummary.marker`。
- [X] T054 [P] [US5] 在 `cloudfunctions/family/core/cloudbase.ts` 与 `cloudfunctions/family/roster/commands.ts` 实现家庭读写、逐户验权摘要及孩子变更版本，资料变更不触发自动分工。依据 [data-model.md §4](data-model.md#字段索引) 的 `Child.childId`、`Child.nickname`、`Home.childrenVersion`、`Home.profile.version`、`Home.viewRevision`、`Home.agentRevision`。
- [X] T055 [P] [US5] 在 `apps/miniprogram/src/services/mock/roster.ts` 和 `apps/miniprogram/src/services/mock/store.ts` 对齐旧家默认、家庭头像、本人目录与资料冲突，重跑 T049。
- [X] T056 [US5] 在 `apps/miniprogram/src/services/roster.ts` 和 `apps/miniprogram/src/services/session.ts` 提供有权查看的家庭摘要与旧称呼回退，切家、失权、代次变化时清空，资料刷新不重建会话。
- [X] T057 [P] [US5] 在 `apps/miniprogram/src/pages/family/index.tsx`、`apps/miniprogram/src/pages/family/FamilyProfile.tsx` 与 `apps/miniprogram/src/components/Sheet.tsx` 实现资料展示、编辑、预设与自选头像、取消、恢复默认和同名切家。复用头像处理能力，保留小橘子助手形象。
- [X] T058 [P] [US5] 在 `apps/miniprogram/src/pages/home/index.tsx`、`apps/miniprogram/src/components/time.ts`、`apps/miniprogram/src/components/TaskRow.tsx` 和 `apps/miniprogram/src/pages/task/index.tsx` 接家庭标识、固定首页标题、孩子筛选与事项昵称，保持原文、打卡和位置。依据 [data-model.md §4](data-model.md#字段索引) 的 `TaskView.childId`、`TaskView.childName`、`TaskView.childAvatar`。
- [X] T059 [P] [US5] 在 `apps/miniprogram/src/pages/class/view.tsx`、`apps/miniprogram/src/pages/review/index.tsx`、`apps/miniprogram/src/components/ChatCard.tsx`、`apps/miniprogram/src/components/HomePlans.tsx` 和 `apps/miniprogram/src/components/Preparation.tsx` 统一领取、核对、保存家庭与已选孩子的显示，重名不改变目标。
- [X] T060 [US5] 在 `apps/miniprogram/src/services/chat/merge.ts` 和 `apps/miniprogram/src/pages/notice/index.tsx` 优先使用有效名单，补齐跨家 publicDraft 隐私过滤。同步核对 `cloudfunctions/family/sources/commands.ts` 与 `apps/miniprogram/src/services/mock/roster.ts` 的公开投影，重跑 T050、T052。
- [X] T061 [US5] 在 `packages/contracts/src/invite.ts` 集中定义默认、单孩、双孩、重名和长称呼的邀请文案生成与逐项版本匹配。依据 [data-model.md §4](data-model.md#字段索引) 的 `Invitation.intro`、`GeneralInvite.intro`、`Invitation.intro.profileVersion`、`Invitation.intro.childrenVersion`、`GeneralInvite.intro.profileVersion`、`GeneralInvite.intro.childrenVersion`、`Intro.headline`、`Intro.note`。
- [X] T062 [US5] 在 `cloudfunctions/family/invites/commands.ts`、`cloudfunctions/family/invites/general.ts` 和 `apps/miniprogram/src/services/mock/collaboration.ts` 接预览、创建复核、开卡按项回退与操作摘要。拒绝伪造文案，旧卡及非待接受状态不返回个性化内容，重跑 T051。
- [X] T063 [US5] 在 `apps/miniprogram/src/pages/family/invitation.tsx` 与 `apps/miniprogram/src/pages/invite/index.tsx` 接两项独立选择、预览及误转告知，管理员核对后再生成邀请。收卡页分别替换标题与副标题，微信外层封面保持通用。
- [X] T064 [US5] 在开发者工具按 E1–E4 逐一验证，记录八种组合及旧卡、改名、失效、窄屏和切家画面于 `specs/006-family-identity-invites/quickstart.md`。对照数据返回确认未传家庭照片或名单。

**检查点**　识别家庭和孩子不影响原有权限、原始任务、分享边界或助手身份。

## Phase 8 · 集成与验收

- [X] T065 在 `tests/integration/schedule-cloud.test.ts` 和 `tests/integration/family-access.test.ts` 按 SC-004 重跑五类竞争各五轮，加测两家同时加入、切家与删除、不同卡占用、同号换参、提交后失联和恢复，核对最终名单与任务。
- [X] T066 按 `specs/006-family-identity-invites/quickstart.md` 执行类型检查、专项、集成、全量测试和三类构建。核对新增用例实际收集并记录各组计数与输出，不相加重叠结果。
- [X] T067 按 SC-005 在 `specs/006-family-identity-invites/quickstart.md` 记录本地春游全流程、家庭 A 与 B 隔离、妈妈加入后同步打卡、重复领取、临时代接撤销与长期偏好回归。对照 `README.md` 样例。
- [X] T068 在微信开发者工具走完整模拟回归，核对 A1–E4、默认和大字号、窄屏、遮罩、输入焦点、滚动、断网恢复及新能力不可用时的旧版退路。将虚构数据截图和环境说明整理到 `docs/design/family006/README.md`。
- [ ] T069 独立测试云具备对应版本与隔离家庭后，在 `specs/006-family-identity-invites/quickstart.md` 单列真实并发证据，按 SC-003、SC-004 验证账号与家庭锁、同名、失权、跨家、过期及维护作业重试。
- [ ] T070 仅在获得真实测试分享授权后，用独立微信测试账号验证指定邀请和通用申请，实测旧卡、误转、审批前隔离、跨端恢复与 SC-008 的八组内外文案，脱敏记录在 `specs/006-family-identity-invites/quickstart.md`。
- [ ] T071 按 SC-006、SC-007 在 iOS 和 Android 真机复测选图、拒绝权限、长称呼、键盘、大字、读屏及多家庭选择。记录设备与结果到 `specs/006-family-identity-invites/quickstart.md`。
- [ ] T072 按 SC-001、SC-002 分别组织首次身份设置与两类邀请试用，统计独立完成率、用时和访问时机理解情况，在 `specs/006-family-identity-invites/quickstart.md` 仅记匿名结果。
- [ ] T073 在 003 帮忙、004 活动和其他真实入口具备条件后，补齐 A2 与 SC-005 尚缺的真实卡片直达、家庭打卡、跨家领取和帮忙撤销证据，分别标明依赖版本于 `specs/006-family-identity-invites/quickstart.md`。
- [X] T074 在 `specs/006-family-identity-invites/quickstart.md` 汇总检查、未验和恢复记录。同步 `specs/implementation-order.md` 及 `README.md` 的实际进度。每次验收后及时取消本轮有效邀请、清理专用测试资料并恢复模拟入口。

## Dependencies & Execution Order

- **公共基础**　T001–T003 → T004–T008。按编号执行，每个并行组完成后再进入下一项。相同文件跨组串行，禁止把同阶段的全部 [P] 一起执行。
- **US1**　依赖公共基础，不依赖任何发卡能力。T016 是首轮本地验收点。
- **US2**　可用预置家庭独测。T020 的加入事务、T021 的受邀写入和 T023–T024 的两端页面供 US3 复用。共改家庭页时先完成 T015。
- **US3**　复用 US2 的加入和开卡能力。T034 清理与 T035 模拟实现均通过后再接通用入口。真实跨账号验收不阻塞模拟开发。
- **US4**　可先用预置成员测资料权限。删除、撤回和重入联验需要 US2、US3 两条入家路径，T048 在 T040 后验收。
- **US5**　资料与任务显示可用预置家庭验证。T057 在 T047 后合入家庭页。T061–T064 需要 US2、US3 的创建和开卡契约。未实现个性化前，两类卡均用默认文案。
- **收尾**　五个本地检查点 → T065–T068。T069–T073 按各自条件逐项核实，缺条件不勾选。T074 可先汇总已完成范围，后续补验时同步更新。不得以模拟、构建成功或文档检查代替真机和云端结果。

## Parallel Opportunities

| 阶段 | 前置完成 | 可并行的任务 | 互不重叠的工作 |
| --- | --- | --- | --- |
| 基础 | T003 | T004、T005 | 事务测试与模拟运行时测试 |
| US1 | T008 | T009、T010 | 名单契约与处理器回滚 |
| US1 | T011 | T012、T013 | 云端与模拟端身份命令 |
| US2 | T016 | T017、T018 | 分享页面与指定接受处理器测试 |
| US2 | T022 | T023、T024 | 发卡与收卡页面 |
| US3 | T026 | T027、T028、T029 | 契约、模拟多账号与云处理器测试 |
| US3 | T033 | T034、T035 | 维护作业与模拟版 |
| US3 | T036 | T037、T038 | 申请人表单与管理员审批面板 |
| US4 | T040 | T041、T042 | 本人资料与成员失权测试 |
| US4 | T043 | T044、T045 | 云端与模拟端成员管理 |
| US5 | T048 | T049、T050、T051、T052 | 家庭资料、任务称呼、邀请文案与隐私测试 |
| US5 | T053 | T054、T055 | 云端家庭资料与模拟存储 |
| US5 | T056 | T057、T058、T059 | 家庭编辑、日程展示与领取保存入口 |

## Implementation Strategy

| 建议批次 | 任务范围 | 可交付结果 |
| --- | --- | --- |
| 第一轮 MVP | T001–T016 | 首次设置、跳过、补选与已有分工保护 |
| 第二轮 | T017–T026 | 妈妈通过指定邀请加入 |
| 第三轮 | T027–T040 | 爷爷自行登记与管理员审批 |
| 第四轮 | T041–T048 | 本人资料、成员管理和失权恢复 |
| 第五轮 | T049–T064 | 家名、头像、孩子昵称及可选邀请文案 |
| 联验 | T065–T074 | 本地回归、真实环境、试用和结果汇总 |

每轮先验证失败用例，再完成契约、两端实现和页面回归。真实环境仅使用隔离测试资料，分享须另有授权。不操作生产，不提审、不发布，不新增付费资源。按本表推进 006，之后回到 005 输入与历史，保留 005 T025 的独立补验。
