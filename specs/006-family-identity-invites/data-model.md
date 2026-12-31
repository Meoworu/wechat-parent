# 006 家庭身份和邀请数据模型

本文件描述拟议增量。沿用 orange_schedule 的家庭、账号、成员和指定邀请。字段对应 [001 模型](../001-family-schedule/data-model.md) 与 [006 命令](contracts/commands.md)。

## 1. 家庭与家人

| 对象 | 字段与约束 | 可见范围 |
| --- | --- | --- |
| Account | actorId、familyIds、familyId。前者由可信微信身份映射。加入时去重追加，当前家庭只在本人选择或已失权后变化 | 仅返回本人现有会话字段 |
| Home | 现有 members、roster、pending。新增可选 identityPrompt、generalInvites、profile 和 childrenVersion。viewRevision 随可见变化递增，纯邀请与跳过不增加 agentRevision | 仅按用途取字段，禁止下发整户 |
| Membership | familyId × actorId 唯一。role 为 owner 或 member。state 为 active 或 removed。重新加入提升 membershipGeneration。本人称呼可暂缺 | 访问校验、本人身份 |
| Caregiver | caregiverId 稳定。label 为管理员维护的亲属称呼，displayName 为本人选填昵称，avatar 为预设或 JPEG 缩略图，memberRef 指向一个有效成员。改名不改 ID | 已加入家人。待接受指定邀请只给目标称呼 |
| Child | 继续作为照护对象，不可用作绑定、邀请或审核目标 | 仅家庭内部。邀请打开页只可收到第 4 节所述的展示短句 |

### 本人身份

- 新建家庭写 identityPrompt = new。既有家庭缺字段视为 skipped。只有未绑定的管理员可看见提示状态，关闭、跳过均写 skipped。绑定后以有效 Membership.caregiverId 和反向 memberRef 为准。旧绑定优先，跳过写入不能覆盖已绑定结果。
- 同一家庭内，成员最多绑定一人，家人最多关联一个账号。已有称呼按 caregiverId 与 version 核对，不能绑定待接受或已有账号的记录。创建并绑定时去除首尾空白，空值拒绝，同名则要求先核对列表，事务失败不残留新家人。
- 现有称呼沿用 nonBlank。昵称去首尾空白，空白等同未填，非空最多 20 字符。头像沿用 avatarSchema，含前缀的 JPEG 数据串最多 16,384 字符，不能提交网络地址、原图路径。绑定已登记的家人时，未填写的资料保留原值。本人可显式清空昵称或恢复默认头像，管理员改别人称呼时不覆盖对方个人资料。

## 2. 两种邀请

**指定邀请**沿用 Home.pending 与 invitation 文档，旧记录没有模式字段也按指定处理。通过邀请摘要定位，目标固定为 caregiverId。有效时禁止修改、删除、自绑该称呼或用通用申请占用它。取消时沿用原删除入口，过期时立即从有效列表排除。已接受记录保留原有本人重开校验。

**通用邀请**新增独立 generalInvite 文档，以现有 inviteDigest 计算引用摘要，使用独立文档键前缀。创建时由管理员与 inviteId 生成用途独立的引用，只在明确发卡时返回。任何一种邀请都不能仅凭目标 ID 访问。

| 位置 | 最少字段 | 用途 |
| --- | --- | --- |
| Home.generalInvites[] | inviteId、refDigest、version、expiresAt、state、applicantId? | 仅有效 pending、reviewing 索引。审核和撤回通过索引找到同一份记录。禁止加入 rosterView、家庭记忆和公开卡 |
| 通用邀请公共存储字段 | id、kind=generalInvite、familyId、inviteId、refDigest、issuerId、state、version、updatedAt、expiresAt、due? | id 为文档键，version 从 1 开始。expiresAt 为创建时刻加 24 小时，服务端毫秒时间。due 供维护作业扫描 |
| reviewing 附加字段 | applicantId、requestedLabel、displayName?、avatar?、appliedAt | 仅申请人及当前本家管理员可见申请资料，均不返回账号标识。资料只保存一份 |
| accepted 附加字段 | acceptedBy、acceptedGeneration、caregiverId | 只保留重开所需关联。资料已归入家人，转正时清空申请字段和 due |
| 其他终态 | state、结束时间、原申请人匹配标记（如有）、due | 删除昵称、照片、所填称呼。本人只见已结束，其他收卡人见不可用。保留最少结果 24 小时后删除，之后统一不可用 |

### 状态与副作用

| 起点 | 动作 | 终点 | 同一事务内的变化 |
| --- | --- | --- | --- |
| 指定 pending | 本人确认 | accepted | 沿用目标家人，写入成员及账号，删除待接受索引 |
| 指定 pending | 管理员取消或到期 | cancelled 或 expired（逻辑状态） | 保留原称呼和分工，旧入口不可用 |
| 通用 pending | 受邀人申请 | reviewing | 记录申请资料及索引占用，版本加一，不写成员 |
| 通用 reviewing | 管理员同意 | accepted | 新建或明确关联一位家人，入家，删除索引及原申请资料 |
| 通用 reviewing | 管理员拒绝或本人撤回 | rejected 或 withdrawn | 清除申请资料，释放索引 |
| 通用 pending 或 reviewing | 管理员取消或到期 | cancelled 或 expired | 清除申请资料，释放索引 |

- 同一家庭每个申请人最多一份有效待确认申请。两种邀请提交前都检查 active 成员和未过期的占用，排除正在批准的本申请。已占用者不消耗第二张卡。审查候选仅限本家同称呼、未绑定、无有效指定邀请的记录。新增时检查最终称呼与现有称呼可区分，不自动选择近似或同名记录。
- 有效期判定为 now < expiresAt。到期与接受互斥，已接受关系不因时间失效。读取时过滤到期记录，写入时剔除过期索引。维护作业按 kind、state、due 找到候选，重新锁家、读文档并验证到期，处理时仅删除匹配的旧索引，不能清掉新申请。未清理成功时仍禁止读取，下一轮补清。
- 删除成员后，即使记录仍为 accepted，也要核对本人、有效成员、绑定称呼与接受时代次。旧授权永远不能使新成员继承旧任务或提醒。沿用 member.remove、retire/currentTask、维护作业和记忆清理规则。

## 3. 一致性和故障恢复

1. 管理员命令校验当前 actorId、familyId、membershipGeneration 和 owner。受邀命令不要求先加入，先按引用定位家庭，再用可信账号校验本人。锁前结果只用于定位。
2. 同一事务先锁目标 Home，涉及账号写回再锁目标 Account，统一顺序。账号锁在现有 Tx 增加 lockAccount，使用无业务影响的账号修订字段，缺字段从零兼容。family.select、加入、删除同步遵循此顺序，锁内重读账号再修改，避免并发切家或加入两个家庭互相覆盖。首次无账号沿用初始化流程并对并发首建验证唯一性。
3. 锁内重新核对邀请、索引、状态、版本、到期、当前成员与账号资格。批准关联已有称呼需另验其版本。写 Membership、家人记录、Account.familyIds、邀请结果、索引及回执一次提交。加入只给 member 权限。只在实际转正时触发已有成员变更扩展一次。
4. 家庭写复用 ctx.write 的本人、家庭、操作号、成员代次和输入摘要。受邀侧沿用独立操作回执，新增操作共享本人和操作号的唯一范围，摘要覆盖命令、引用、预期版本和正规化资料。不同邀请并发复用同号时由唯一写入裁决。回执不存原始资料，新增回执 24 小时清理。过期后只看当前事实，不自动补发写请求。
5. 对已完成请求先验证当前可见性与原操作归属，再返回当前结果，不因旧版本误报重复成功。新写才要求版本等于当前值。状态变化后按最新结果展示。模拟存储升级保留旧记录，资料和明文引用不得复制到操作历史。

## 4. 家庭资料与展示范围（US5）

| 对象 | 字段与规则 | 读取范围 |
| --- | --- | --- |
| Home.profile | 可选 name、avatar，独立 version。旧家未设置视为版本 0。首次设置、修改和恢复默认均递增版本，清空后保留版本 | 管理员写入，当前有效成员读取。头像独立于孩子和照护者，复用 avatarSchema |
| Home.childrenVersion | 旧家默认为 0。新增、删除孩子或修改昵称时递增。跳过引导、改分工、打卡不变 | 管理员核对邀请文案用，收卡人不可见 |
| FamilySummary | familyId、profileVersion、name?、avatar?、区分同名家庭的本人专用标记。未命名使用备用称呼 | 只返回本人仍有有效成员关系的家庭，不含孩子、家人和日程。标记只用于显示，不直接展示内部 ID |
| Invitation.intro、GeneralInvite.intro | 可选 profileVersion、childrenVersion。仅保存管理员本次勾选项对应的版本，缺字段表示未授权。两种邀请沿用各自的存储位置 | 仅在新版 invite.open 对有效 pending 生成已确认的 headline 或 note。版本、名单、头像及原始资料均不返回 |
| TaskView | childId 关联当前有效孩子，再取 childName 和 childAvatar。未关联、孩子已删除或名单不可用时省略昵称与头像 | 当前家庭。动态显示不写入任务标题、原文、公共快照或跨家草稿 |

- 家名去除首尾空白，空白输入提示重填，恢复默认须明确操作。头像沿用预设或重绘后的 JPEG，禁止保存原始文件路径。资料写入沿用家庭锁、版本和回执，成功后仅提升 profile.version 与 viewRevision，不触发重新分工。跨家摘要按本人身份和成员代次隔离，失权先清除旧展示。
- 邀请核对时只提交已选项的版本。创建时逐项复核，不接收客户端自填的邀请标题、昵称或头像。开卡时逐项比对当前版本，失配项回到默认，不影响其他已确认项。恢复默认后再设置同样名字也不能沿用旧授权。展示设置如需变更，取消未使用的旧邀请后重新核对发卡。
- 单个孩子可生成昵称，两个不同昵称可并列。三人及以上、重名或组合称呼超过 8 个可见字符时使用「孩子们」。限制只用于邀请短句，不限制孩子昵称的录入或家庭内查看。名单顺序只影响并列展示，不用于确定任务归属。
- 邀请已提交申请、被取消、到期、失效或读取失败时停止返回邀请短句。已加入后通过成员权限重新获取家庭资料。已授权显示的文字有被看到或截屏的可能，取消邀请只能阻止后续访问。

## 字段索引

供[实施任务](tasks.md)定位上文的字段约束。下表列出逻辑名称，回执键和返回投影不要求重复存储。旧版文档和模拟数据的字段别名沿用原有映射。

| 章节 | 字段 | 约束归属 |
| --- | --- | --- |
| §1、§3 | `Account.actorId`、`Account.familyIds`、`Account.familyId`、`Account.revision` | 可信身份、家庭集合和当前选择。revision 指账号锁使用的兼容修订值 |
| §1 | `Home.members`、`Home.roster`、`Home.identityPrompt`、`Home.viewRevision`、`Home.agentRevision` | 成员、名单、首次提示和两类修订 |
| §1 | `Membership.familyId`、`Membership.actorId`、`Membership.role`、`Membership.state`、`Membership.membershipGeneration`、`Membership.caregiverId`、`Membership.version` | 家庭内唯一成员及代次。身份写入核对成员版本 |
| §1 | `Caregiver.caregiverId`、`Caregiver.label`、`Caregiver.memberRef`、`Caregiver.version`、`Caregiver.displayName`、`Caregiver.avatar` | 稳定的家人记录、本人反向关联、编辑权限和资料校验 |
| §1、§4 | `Child.childId`、`Child.nickname` | 孩子关联与显示昵称，不参与成员绑定 |
| §2 | `Home.pending`、`Invitation.familyId`、`Invitation.inviteId`、`Invitation.caregiverId`、`Invitation.refDigest`、`Invitation.version`、`Invitation.expiresAt`、`Invitation.state`、`Invitation.acceptedBy`、`Invitation.acceptedGeneration` | [既有指定邀请](../../packages/contracts/src/invite.ts)的家庭归属、有效期与重开校验 |
| §2 | `Home.generalInvites`、`Home.generalInvites[].inviteId`、`Home.generalInvites[].refDigest`、`Home.generalInvites[].version`、`Home.generalInvites[].expiresAt`、`Home.generalInvites[].state`、`Home.generalInvites[].applicantId` | 通用邀请有效索引，申请人占用只在待审时存在 |
| §2 | `GeneralInvite.id`、`GeneralInvite.kind`、`GeneralInvite.familyId`、`GeneralInvite.inviteId`、`GeneralInvite.refDigest`、`GeneralInvite.issuerId`、`GeneralInvite.state`、`GeneralInvite.version`、`GeneralInvite.updatedAt`、`GeneralInvite.expiresAt` | 通用邀请公共存储字段与状态转换 |
| §2 | `GeneralInvite.applicantId`、`GeneralInvite.requestedLabel`、`GeneralInvite.displayName`、`GeneralInvite.avatar`、`GeneralInvite.appliedAt` | 待审申请。称呼、昵称和头像沿用 §1 校验 |
| §2 | `GeneralInvite.acceptedBy`、`GeneralInvite.acceptedGeneration`、`GeneralInvite.caregiverId` | 已加入的本人关联和代次 |
| §2 | `GeneralInvite.endedAt`、`GeneralInvite.applicantMatch`、`GeneralInvite.due` | 结束时间、原申请人匹配标记及清理时间 |
| §3 | `Receipt.operationId`、`Receipt.payloadDigest`、`Receipt.generation`、`Receipt.expiresAt` | 操作号参与回执键，摘要核对操作内容，家庭侧校验成员代次，按时清理 |
| §4 | `Home.profile`、`Home.profile.name`、`Home.profile.avatar`、`Home.profile.version`、`Home.childrenVersion` | 家庭资料和孩子展示资料各自的修订 |
| §4 | `FamilySummary.familyId`、`FamilySummary.profileVersion`、`FamilySummary.name`、`FamilySummary.avatar`、`FamilySummary.marker` | 有权查看的家庭摘要，marker 为本人区分同名家庭的显示标记 |
| §4 | `Invitation.intro`、`Invitation.intro.profileVersion`、`Invitation.intro.childrenVersion`、`GeneralInvite.intro`、`GeneralInvite.intro.profileVersion`、`GeneralInvite.intro.childrenVersion` | 两种邀请分别保存本次确认的资料版本 |
| §4 | `Intro.headline`、`Intro.note` | 仅供有效开卡响应的两行展示文案 |
| §4 | `TaskView.childId`、`TaskView.childName`、`TaskView.childAvatar` | 当前家庭内的任务归属和动态展示 |
