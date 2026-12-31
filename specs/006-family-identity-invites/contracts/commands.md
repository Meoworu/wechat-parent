# 006 家庭身份和邀请命令契约

以下为拟议契约，新增命令与旧命令分列。沿用 [共享命令](../../../packages/contracts/src/commands.ts) 的严格输入校验及 Result 封装。状态、字段上限与锁顺序见[数据模型](../data-model.md)。

## 1. 公共约定

- 家庭读带 familyId。家庭写 W 包含 familyId、operationId、expectedVersion，所有操作校验当前家庭和成员代次。账号与角色取可信会话。新增记录的预期版本为 0，已有对象取页面最后核对的版本。
- 收卡读 R 只有 inviteRef。收卡写 C 包含 inviteRef、operationId、expectedVersion。引用为 48 位小写十六进制，类型由服务端查得。禁止传入 actorId、家庭、角色权限或指定绑定对象。严格拒绝多余字段。
- Profile 只含可选 displayName、avatar。加入时省略字段表示沿用现状。本人编辑时仅修改显式传入的字段，可用 null 清空。昵称不参与身份匹配。
- 所有时间以服务端为准，界面按上海时间展示截止时刻。所有返回按下表白名单构造。禁止返回整户、其他申请、账号标识、原始回执或引用摘要。既有会话和家人名单保持原授权范围。
- 写操作首次提交固定操作号和内容。提交中不能换人、换家后继续提交或连续创建新号。同号不同参数报 IDEMPOTENCY_CONFLICT。改变已核对的资料需要重新确认和新操作号。

## 2. 家庭侧

| 命令 | 输入 | 返回与规则 |
| --- | --- | --- |
| family.identity（新增） | familyId | 本人状态 bound、prompt 或 skipped，含本人 membershipVersion、已绑定时的 caregiverId。仅未绑定的新管理员可为 prompt |
| family.skipIdentity（新增） | W，预期本人 membershipVersion | 管理员跳过，增加本人版本，返回最新本人状态。已绑定时不能清空关系 |
| caregiver.bindSelf（沿用） | W + caregiverId，预期家人版本 | 管理员确认现有称呼，返回 Roster。多人同名时必须提交明确选中的 ID |
| caregiver.createSelf（新增） | W + label，预期 0 | 管理员新增并同时绑定本人，返回 Roster。同名或已有绑定时刷新核对 |
| caregiver.profile（新增） | W + caregiverId + 至少一项本人资料，预期家人版本 | 仅已绑定本人，返回 Roster。不可修改 label、memberRef 或角色权限 |
| caregiver.save、caregiver.avatar（兼容） | 沿用 [原契约](../../../packages/contracts/src/roster.ts) | 前者由管理员维护称呼和未绑定家人资料，已绑定他人的头像只接受省略或原值。后者仅改本人头像。管理员修改自己的称呼与资料时分清操作，避免旧版本覆盖 |
| invite.create（沿用） | W + caregiverId，预期家人版本 | 管理员指定邀请。返回 InvitationCard，即 inviteId、inviteRef、version。有效邀请期间不重复签发 |
| invite.createGeneral（新增） | W，预期 0 | 管理员创建单人通用邀请。返回 InvitationCard + expiresAt。无 caregiverId，不产生家人 |
| invite.manage（新增） | familyId，可带 inviteId | 仅管理员。省略时返回有效邀请摘要列表和待确认数量。摘要仅含 inviteId、mode、state、expiresAt、version，指定卡另含 caregiverId。传入 ID 时只查本家该项，reviewing 可见本次申请资料和提交时间。已结束仅返回终态与版本，已清理则不可用 |
| invite.decide（新增） | W + inviteId + decision，预期通用邀请版本 | 仅管理员对 reviewing 作决定，返回 inviteId、state、version。成功后刷新名单和待确认数量。只对原提交人转正 |
| invite.cancel（扩展） | W + inviteId | 管理员取消仍有效的本家邀请。保留原 Roster 返回，通用申请一并关闭。取消后重新读管理列表 |
| caregiver.remove、member.remove（沿用） | W + caregiverId | 管理员按未绑定或已加入分别操作，禁止删除本人、其他家庭成员或仍有有效指定邀请的目标。返回 Roster |

decision 严格三选一。reject 不带目标。create 带经管理员确认的 label，默认使用申请称呼，发生同名需区分后再提交。link 带 caregiverId 和 caregiverVersion，只能关联当前家庭内符合条件的同名记录。申请人信息由邀请文档提供，审批请求不重传申请人或头像。

管理员查看历史结果时，先验当前管理员资格。指定卡从本家 pending 核对，有效外的指定卡按原规则结合 roster 确认。通用卡按本家管理员与 inviteId 重新定位，并复核 issuerId、familyId。列表和详情都不返回分享路径。

### 家庭资料和开卡文案（US5）

| 命令 | 输入 | 返回与规则 |
| --- | --- | --- |
| family.directory（新增） | 当前 familyId | 按可信账号列出本人有效的 FamilySummary。逐家核对资格，不能传入其他人的账号或任意家庭列表。只给本人选择家庭使用 |
| family.profile（新增） | familyId | 当前家庭有效成员可看 name?、avatar?、version。旧家无资料时返回 version=0。只对管理员开放编辑入口 |
| family.saveProfile（新增） | W，预期家庭资料版本，另带 name 或 avatar，至少一项 | 仅管理员。省略字段保留，null 表示明确恢复默认。不得写入成员或孩子资料。成功返回当前资料，版本冲突时先核对最新值，禁止静默覆盖 |
| invite.previewIntro（新增） | familyId | 仅管理员。返回默认文案和当前可选的两行预览，每项附对应版本。没有家名或孩子时省略相应选项。读取不创建邀请 |
| invite.create、invite.createGeneral（扩展） | 上表原参数加可选 intro，内含选中的 profileVersion 或 childrenVersion | 服务端复核选项存在且版本一致才创建。缺省关闭，版本不一致报 STALE_VERSION，重新预览确认。选项纳入操作摘要。同号重试只核对已有邀请，不扩展展示范围 |

invite.open 的 pending 结果可附 intro，字段仅为 headline?、note?。只返回勾选且版本仍匹配的已生成文案，缺项用[默认文案](interface.md)。不得返回家庭照片、原始姓名列表、家庭编号或允许自行查询资料的凭据。其他状态及旧 invite.inspect 均不附 intro。原申请人查看本人自填资料的权限保持不变。

## 3. 收卡侧

| 命令 | 输入 | 返回与规则 |
| --- | --- | --- |
| invite.open（新增） | R | 按下表返回单一状态。重开只读，不能创建申请或切家 |
| invite.join（新增） | C + Profile | 仅指定 pending。确认后返回 accepted 和 familyId。不接受修改目标或角色 |
| invite.apply（新增） | C + requestedLabel + Profile | 仅通用 pending。返回 reviewing、version、expiresAt。无家庭访问权 |
| invite.withdraw（新增） | C | 仅原申请人撤回 reviewing。返回 withdrawn、version，立即清空资料 |
| invite.inspect、invite.accept（兼容） | 沿用 [原指定邀请契约](../../../packages/contracts/src/invite.ts) | 仅指定卡，返回原结构，旧 accept 仍校验非空昵称。与新 join 走同一资格核验和入家事务。通用卡一律 LINK_UNAVAILABLE |

| invite.open 观察者及状态 | 可返回内容 |
| --- | --- |
| 有效指定卡，尚未加入 | state=pending，mode=targeted，version、expiresAt、targetLabel、可选 intro。无既有家人昵称、头像和名单 |
| 有效通用卡，尚未申请 | state=pending，mode=general，version、expiresAt、可选 intro。无当前家庭称呼列表 |
| 原申请人，等待批准 | state=reviewing，version、expiresAt、本人提交的 requestedLabel 及选填资料 |
| 原接受人或已获批者，成员关联仍有效 | state=accepted、familyId。本人点「查看家庭待办」才选择该家庭 |
| 原申请人，申请已结束且仍有最少结果记录 | state=ended，不展示原因、他人或原资料 |
| 无效、误用、他人已占用、他人已接受、成员已失权 | LINK_UNAVAILABLE，无家庭资料。已在本家或另有申请者不占新卡，可提示核对原入口 |

## 4. 中断、冲突与兼容

| 条件 | 恢复 |
| --- | --- |
| CHECK_STATUS 或写入丢回包 | 受邀人重读 invite.open。管理员按操作重读 invite.manage、family.identity、family.profile 和 family.roster。状态已变化则显示事实。同一页确认仍未完成时才允许原号重试 |
| 创建邀请后没有取到卡片引用 | 先查看管理列表，同一会话保留原号，只有原创建者同号同参且邀请仍待接受才可恢复原引用。退出页面后无原号时，可取消对应有效邀请再发新卡。不能按同名称呼猜成功 |
| STALE_VERSION 或 REVIEW_REQUIRED | 重新加载目标资料，保留当前合法输入，重新选人并确认。不能默认改成新建或关联其他人 |
| FORBIDDEN、LINK_UNAVAILABLE | 清空无权看的资料及待执行动作，返回本人有权进入的页面。不得沿用旧代次 |
| INVALID_INPUT、OFFLINE、UNAVAILABLE | 输入问题就地提示。网络恢复后可重读。旧服务不支持新版时不把通用卡降级成指定接受 |
| 已加入但切家中断 | selectHome 按 session.open 核对。仍在原家庭时保留「进入家庭」，不再接受邀请 |

旧卡缺 mode 按指定卡读取。原有 invite.inspect 的 pending/version 和 accepted/familyId 结构保持不变。新版开卡不能仅凭页面参数推断用途。旧版客户端无法处理通用邀请时只能提示不可用，不提供其他入家路径。
