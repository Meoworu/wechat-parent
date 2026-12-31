# 005 卡片动作与跨需求契约

[模型](../data-model.md) · [001 家庭命令](../../001-family-schedule/contracts/family.md) · [002 准备清单](../../002-family-agent/contracts/preparation.md) · [003 单项交接](../../003-share-task/contracts/handoff.md) · [004 活动与领取](../../004-activity-invitation/spec.md)

## 1. 共同约束

业务命令走已有 Bus 和 orangeFamily 的 `{action,input,scope?}`。成功 `{ok:true,data}`，失败 `{ok:false,code}`。身份取可信微信上下文，来自客户端的角色或归属没有授权效力。家庭命令要求 familyId 与当前 actorId、家庭、membershipGeneration 全部复核。个人报名只要求当前账号及有效活动访问权。所有写入再核目的、对象、版本和截止，严格验型，未经注册的命令返回 UNAVAILABLE。下文 W 表示 operationId，F 表示 familyId 及信封中的 scope，V 表示 expectedVersion。

- 每次用户动作冻结目标和内容，每个步骤使用独立 W，重试同一步保持号和载荷。家庭写在 ctx.write 内按家庭锁后重读，摘要不符返回 IDEMPOTENCY_CONFLICT。活动跨家庭写另按活动版本裁决。事务体不得调用模型、外部分享或发提醒。
- 发起动作前和页面重开时从真实业务读取可执行状态。网络未明时停用冲突动作，先核对状态，不用“再建一个”恢复。重放返回当前有权结果。切家、离开、被移除或重新加入旧代次时终止后续步骤，不能从旧页面继承权限。
- 模型输出没有执行权。用户有意点击后才保存或发起业务。所有对外分享展示独立的公开预览，用户主动确认并通过微信打开转发。预览尚未激活对外不可见。确认失效时收卡端提示暂不可用。微信面板返回、复制路径、激活成功均不能证明送达。
- 只在有权限和对应能力时展示可用按钮。暂不可用时提示具体原因并保留可执行的自用、编辑入口。激活后即便取消微信转发，也保留本人发布记录，继续分享复用原引用。

## 2. 路由和原卡按钮

| 卡片 | 当前入口及前置 | 动作链 | 成功与取消 |
| --- | --- | --- | --- |
| home | 加入日程，明确目标家庭 | 对话新卡统一走来源保存与自用领取，家庭待办的初始行可见性为 home | 查看日程，无分享。以后转邀请时绑定原组织待办，不再建一条 |
| list | 加入日程 / 发布任务，互相独立 | 加入走来源与领取。发布走 source.save → class.preview → 本人确认 class.activate → 微信分享 | 预览可 class.cancel。只发布不领。已发布可查看领取及再次分享。自用后仍可发布 |
| activity | 加入日程 / 叫上朋友一起 | 完整性核对 → 先保存或复用组织安排 → 确认 ready → activity.preview → 本人确认 activity.publish → 主动分享 | 退出预览仍可查看日程。已发布可查看详情和继续邀请。保存不产生回复 |
| help | 加入日程 / 请人帮忙 | 检查日期、接送时刻和有效期，选择有权操作的一级待办或保存后定位其 taskId → help.prepare → 本人确认 help.activate → 主动分享 | 查看响应和核实。取消预览、单纯收到响应均不转移责任 |

首页手动「加一件」仍走 task.create。对话内明确引用已存在任务时按原 taskId 打开，不能让标题相同成为绑定依据。家庭待办另作邀请时复用原安排，公开内容须单独核对。转班级任务时另行填写公开内容，在原来源下使用新的公开行键，保留原私人行及已有副本。用户可以在本机从已有可公开事实选取，明确标为私人的内容不得提升或自动复制到公开行。

## 3. 现有能力及必要扩展

| 能力 | 输入和结果 | 范围与约束 |
| --- | --- | --- |
| preparation.preview，现有 | F + notice、hints?、childId? 或 sourceId/copyId → preparation | 仅当前家庭可见，子女与偏好版本复核。失败允许无建议保存。其他家庭领取后按本家副本预览与 preparation.apply |
| source.save / source.resolveDraft，现有 | 首次 F+W、revision=0、draftRef、membershipGeneration、title、reviewedItems、preparation? → Review。恢复传 F、draftRef、membershipGeneration → new 或 saved + review、claim?、resume? | 每卡稳定随机 draftRef，首次才传。更新用 sourceId 和 revision，不带 draftRef 与输入代次，信封仍验代次。仅私人保存不算分享或领取。相同内容无需再次保存 |
| checklist.claim，现有加扩展 | F+W 和 sourceId+V 或 classRef，plans? → copyId、creating/ready、alreadyClaimed | 自用 V 为来源 revision。冻结一级行与计划，按四个原始行一批，续建沿用同号与同一冻结目标，沿用 resumeClaim。达到续建轮数上限仍显示进行中，ready 前不启动邀请 |
| class.preview / activate / cancel，现有加扩展 | F+W+V，预览带 sourceId → previewRef、list。确认或取消带 previewRef，激活取胜出的 classRef，新版另取 publicationId | 使用 projectList 重新核对 public 行、标题、人名及隐私。快照不可变，设备竞争以 Publication 唯一激活记录为准。对外只发通用封面及 /pages/class/index?ref=… |
| class.open，现有 | classRef → list、claimed | 仅公开要求与本家领取标记。不得在此接口返回对照、家庭或名单。现存 visit 不能当领取或已读证明 |
| task.check / task.setDone / assignment.choose，现有 | F+W+V、父 taskId，勾子项另带 itemId、done → 最新任务 | 子项 V 是自己的 doneVersion，整件打卡 V 是父 doneVersion，分工按任务 version。子项没有独立负责人。重复提交不影响其他子项 |
| help.*，003 依赖 | help.prepare(F,W,V,taskId,instruction,accessUntil?)，help.activate(W,V,previewRef)，help.status、help.review、help.confirm、help.revoke 仍按 003 | 真实通道待第 8 轮。确认人有权、经核实、不能自我确认。对外只给类别、办理时间、有效期及响应入口。已结束请求不再返回必要说明 |

**对话与旧入口隔离**　旧 [微信 AI 接力](../../001-family-schedule/contracts/wechat-ai.md) 按 pageId、mode=wechatAI、draftRef 进入 pages/review，未保存卡沿用 24 小时规则。不得读取聊天最近草稿替代接力，不更改独立分包、不二次解析。微信客服转待办保持独立。

## 4. 新增业务查询与接收方核对

下表为对话侧调用摘要。清单接口字段和授权以 [004 清单契约](../../004-activity-invitation/contracts/checklist.md) 为准，card.resolve 由 005 维护。class.claimInfo 仅查接收者本家，不能据此读取发布人名单。

| 命令 | 请求 | 输出及授权 |
| --- | --- | --- |
| class.claimInfo | F、classRef | 有效快照和当前家庭复核后返回 new / creating / current / newer / older、告知模式、可恢复的本家步骤。不得回传其他家庭信息 |
| checklist.claim 的 classRef 分支扩展 | 新告知型首次领取额外带 disclosureVersion、alias?（去空 ≤16 字，空用序号） | 服务端检查对应告知版本。旧客户端未展示新告知时返回 REVIEW_REQUIRED，提示重新打开核对，不得静默回传。旧快照保持原路径 |
| class.publications / class.claims | F、cursor?。后者再带 publicationId | 仅原作者同代次和对应来源，返回本人发布摘要，或该版首次领取总数与 alias、ordinal、已领取状态。分页可选 nextCursor。无家庭 ID、已读、打卡或是否更新 |
| card.resolve | F、通过 draftRef 或 sourceId 定位本人卡，或按 copyId、taskId 定位有权的本家结果，每次一个键 | 按归属返回最新引用、阶段、版本、可用动作、可续建标记。禁止解析任意分享令牌或取他人私有来源。独立活动或交接分别走其自身状态接口 |
| preparation.changePreview | F、copyId、目标 classRef，或本人有权的自用变更提案 | 按 002 规划扩展输入，检查同来源和新旧顺序，返回 reviewRef、基线、目标版本、差异行、冲突与失效影响。无业务变更 |
| preparation.confirmChange | F+W+V、copyId、reviewRef、按稳定键选择的 apply / keep / 明确对应关系 | V 是副本版本。成功返回 copyId、appliedRevision、变更摘要与 viewRevision。已生效返回当前状态。不同来源、旧目标、无权、冲突未处理均拒绝 |

**首次领取**　首次创建时冻结快照、接收家庭、告知版本与本次称呼。仅 ready 事务写 firstClaim，按家庭和来源唯一，序号按同版并发唯一分配。后续批次不可用另一个人替换首次称呼，原人失权时暂停并让现有成员重新核对告知后接续，禁止借旧代次完成。原发布家庭、发布人自用、只打开或从未告知的旧卡领取均无反馈。首次领 V1 后更新 V2 仍只在 V1 计一次。发布者看不到该家庭是否采用 V2。

**更新我家**　重发不修改已领家庭。对照以旧公开基线、本家当前值、新版公开事实三方比较。只在有权家庭内显示，点「暂不更新」或返回无副作用。旧版仅展示发布时内容，转向「查看我家清单」，禁止回退。

1. 投影前在服务端保存稳定行与分组映射，预览排除的私有项不进入映射。按角色和稳定键匹配，手改、删除、拆组并组、补充物品均列出受影响内容。历史无映射时先用同版快照与本家原有来源行验证，不能唯一证明则让用户指定对应或手填，不按标题或下标跨版本猜测。
2. 确认事务锁定本家后复核成员代次、版本方向、copy.version、mapVersion、受影响任务 version、detailsVersion、assignmentVersion、handoffVersion、父和每个子项 doneVersion。与核对时不一致则 STALE_VERSION 重新对照。已应用同版的重放只读当前投影。
3. 更新已确认的未完成行，公共同一事实保持 taskId 或子项 ID。已完成行保留原记录，本家时间、私人备注、普通分工及勾选不变。新增项按所选层级新建，删除须明确选择保留本家项或停止未完成项，不能删除历史。保留本家覆盖值的同时推进已核对基线，记录差异选择。
4. 同事务更新映射、已采用版本和家庭视图，处理旧提醒失效及 003 关键变更，返回最新状态。已写入的手机日历提示本人自行检查。无网络副作用。若超过事务预算则整笔回滚，核对现状后再试。未实现安全失效处理的交接场景停在核对，不能暗中改时间。

## 5. 活动动作

[004 活动契约](../../004-activity-invitation/contracts/activity.md) 是活动接口的唯一字段定义。005 直接复用其严格请求类型及返回投影，加入、更新、解除前按目标查 activity.status，使用对应动作要求的全部版本和核对结果。不得在对话层另造精简请求或自动填入最新版本绕过核对。

仅创建者在本人的有效范围打开私人原卡。其他身份通过分享卡进入公开详情。原卡失效不撤销独立的业务记录，发起人可从「我的活动」按当前资格管理。

## 6. 失败恢复

网络失败保留本页输入，用户主动重试。结果未明先查一次，查不到则停在原步骤，不做离线队列或自动重发。媒体清理重试和前台业务刷新独立保留。

| 结果 | 行为 |
| --- | --- |
| CHECK_STATUS / 写入超时 | 任务写查 operation.status，初始来源与自用领取查 source.resolveDraft，其他用 card.resolve、class.claimInfo、activity.status 或 help.status。未确认时只给「核对结果」。若确认未执行才按冻结入参续做 |
| STALE_VERSION / REQUEST_CHANGED | 提示发生变化，重读和重做差异预览，不自动重发旧选择 |
| IDEMPOTENCY_CONFLICT | 禁止用同号提交已改变的内容。先查旧结果，再独立确认新意图 |
| FORBIDDEN / LINK_UNAVAILABLE | 清除过期投影，回到可访问入口，不展示其他家庭是否存在 |
| INVALID_INPUT / REVIEW_REQUIRED | 定位缺项、冲突和公开风险。保留已编辑的草稿 |
| OFFLINE / MANUAL_AVAILABLE / UNAVAILABLE | 保留允许编辑的部分，提示手填、稍后重试或尚未接入。不能展示成功、零人参加或已送达 |
