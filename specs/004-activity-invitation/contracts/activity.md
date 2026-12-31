# 活动邀请、回复与日程契约

[数据模型](../data-model.md) · [005 动作 §5](../../005-chat-to-cards/contracts/actions.md) · [展示规范](../../../DESIGN.md)。本文为待实现契约，mock 与 orangeFamily 共用严格输入校验和白名单返回。

## 调用与授权

使用已有 {action,input,scope?} 和 {ok:true,data} / {ok:false,code}。W 表示 operationId，V 表示 expectedVersion，F 表示 input.familyId 及信封中 actorId、familyId、membershipGeneration。F 要求当前账号、选定家庭、有效成员、代次及资源归属全部匹配。对个人命令不传家庭，服务端以可信 APPID、环境和 OPENID 识别本人，拒收客户端指定的回复者、发起人、同行资料、角色与统计。ref、previewRef、reviewRef 分用途校验。

| 身份 | 允许看到 | 不能据此取得 |
| --- | --- | --- |
| 持有效卡的人 | 最新公开详情、状态、参加总人数、本人回复及允许动作 | 名单、已加入家庭数、家庭成员资格、接送或帮忙权限 |
| 回复者本人 | 本次称呼、选择、人数、本人确认的旧集合事实、本人是否加入家庭及有权目标 | 其他人的回复或家人替自己确认的权限 |
| 发起人 | 上述公开详情、汇总、按活动序号区分的回复称呼、状态、人数和已加入家庭标记 | 对方家庭名称、ID、同行明细、个人日程、提醒、打卡或未回复者 |
| 目标家庭成员 | 已确认给本家的安排和本家进度、变更提示 | 活动名单、回复隐私、外家进度、管理活动的资格 |

## 发起与打开

| 命令 | 输入 | 返回和约束 |
| --- | --- | --- |
| activity.preview | F、W、taskId、taskVersion、[publicFields](../data-model.md)（按 ActivityPreview 逐字段校验） | previewRef、version、card、detail、due。校验有权的已保存一级安排，涉及副本时须 ready。确认公开时间、地点与组织安排一致，对不同值先核对保存。私人出门时间独立 |
| activity.publish | F、W、V、previewRef | activityId、ref、version、arrangementRevision。重验预览、权限、原任务版本、未来时间、公开字段，原子创建绑定、活动、引用与组织目标，不创建回复。已发布同一内容返回同一活动，内容已变化提示重看 |
| activity.open | ref | 当前 detail、status、total、version、arrangementRevision、myResponse?、allowedActions，已取消时 total 为空。错卡统一 LINK_UNAVAILABLE。不创建回复、浏览名单或家庭关联 |
| activity.mine | cursor?、section? | 本人发起和回复过的活动摘要、本人角色、状态、详情入口、nextCursor?。包含拒绝，发起兼回复可合并角色。个人日程分区返回本人的安排。无会话也可回看 |
| activity.status | 查询键三选一，组织 taskId + F、本人 activityId、有效 ref。可附 originalOperationId 和目标，家庭目标带 F | 分列保存、发布、本人回复和指定目标加入的当前状态、版本与允许恢复步骤。预览未发布仅本人可恢复。无原家庭权限时通过 mine 管理活动，不能反查原安排 |

「小橘创建」进入 005，能手填、补齐待确认、改类型。点「叫上朋友一起」前显示“邀请会先加入我家，再由你分享”。沿用 source.save → checklist.claim → ready，已自用直接定位原 taskId。多一级事项要求明确邀请对应哪一件。首次使用按 001 准备默认家庭，无须填写资料。先保存失败停原卡，结果未明先查 source.resolveDraft / card.resolve。退出预览保留日程。未发布引用不得打开。

预览分别展示微信卡面与打开后内容，说明任何持卡人可转发、回复。卡面仅活动类型、公开标题、集合时间、查看邀请入口，固定无个人资料封面，路径 /pages/activity/index?ref=… 。详情增加地点、发起称呼、可选公开说明。敏感内容或时间冲突返回 REVIEW_REQUIRED。首次激活后和再次转发前验证仍开放。微信面板取消仍显示“已发布”，可继续邀请，禁止推断送达。发布后的公开改动仅走下述确认流程。

## 回复、加入与查询

| 命令 | 输入 | 返回和约束 |
| --- | --- | --- |
| activity.reply | ref、W、arrangementRevision、expectedResponseVersion、alias、choice=yes/no、adults?、children? | 本人回复、最新公开总人数。首次版本 0，后续使用本人上次 responseVersion。参加明确提交整数，界面默认 1 大 0 小。拒绝省略人数或均为零。按活动和账号唯一，拒绝解除所有本人参加关联 |
| activity.join | ref、W、targetKind=personal/family、arrangementRevision、version、expectedResponseVersion、expectedLinkVersion、expectedTargetVersion、intent=join/update，家庭另带 F | joined、日程引用、关联与目标版本、状态。须当前有效参加，目标字段来自已核对的活动版本。首次为 0，同目标同版已存在可只加本人关联。更新须明确核对新旧日程并重验任务版本 |
| activity.unlink | ref、W、targetKind、arrangementRevision、expectedResponseVersion、expectedLinkVersion，家庭带 F | 仅解除本人关联并返回当前状态，不能删除他人关联或取消本人报名。活动结束也允许解除本人的隐私关联 |
| activity.summary | activityId、cursor?、group?、knownStatsToken? | 仅发起人。status、statsRevision、statsToken、counts、total、joinedFamilyCount、rows、nextCursor?。三组为 confirmed / declined / pending。每行仅 ordinal、alias、状态、申报人数和 joinedFamily，待确认旧人数标明不计。已取消仅供历史核查 |
| activity.status 目标查询 | ref、targetKind，家庭带 F，准备更新时带 review=true | 同时给出可见范围、已采用事实、待更新内容、targetVersion、linkVersion、受影响任务版本。请求核对时签发限该目标和当前本人十分钟有效的 reviewRef，绑定活动及原日程版本。更新时另带核对结果 reviewRef 和 decisions，绑定 expectedTargetVersion 与本次核对的任务版本向量。个人目标由服务端定位 |

**收卡页**　左「不参加」、右「参加」。首次答复自行确认活动称呼，拒绝无需理由。选择当前家庭成员时只在本机显示有权的家人，本人固定算一次，临时同行者只增减人数。提示同伴只由一人填报。提交前显示“含我共 2 大 1 小”和“发起人会看到你的本次称呼、回复、人数和是否已加入家庭待办”。默认不勾选「同时加入我家待办」。不要求建家、头像或订阅。

**分步提交**　先用独立 W 报名。失败或未知停止。确认成功且勾选时再以另一 W 关联已明示的家庭，先展示要加入的标题、时间、地点、说明和可见范围。失败提示“已报名，日程还没加上”，仅续加。改期先重确认，失权重新选目标，取消禁止续加。个人日程只在本人视图显示。家庭分工另走 001，同行选择不产生分工记忆或邀请。

**同一目标**　已采用当前事实的重复加入不改日程。若共享目标已过时，在 activity.status 获取本家差异、单独确认更新后复用原条目，不能借加入静默覆盖。尚未加入的同家成员可在明确看到影响后同时加入并更新该条目。手改冲突沿用[更正核对](checklist.md)的逐项决定，保留已完成记录和私人安排。确认新回复只变更本人的报名，另一人更新共享日程也不会把本人转为已确认。

**读取与刷新**　原对话卡和详情共用发起人统计，提问时重新拉取，禁止模型猜数字或读取名单。前台详情约每 2 秒单请求刷新，回前台立即重取。汇总和当前页须同一统计令牌，变化时重取首屏，展开名单不提交回复。失联隐藏名单并提示查不到，离页、换账号、切家清空投影并丢弃迟到结果。报名人数只代表申报人数。

## 公开变更与取消

| 命令 | 输入 | 输出 |
| --- | --- | --- |
| activity.changePreview | activityId、V、intent=change/cancel、变更时带新的公开安排，可写原组织安排时带 F | reviewRef、原值和新值、需重确认份数、截止与取消影响、有权时的组织日程差异及提醒和交接影响 |
| activity.confirmChange | activityId、W、V、reviewRef、涉及原组织安排时带 F 和核对选择 | 最新 version、arrangementRevision、状态与有权结果。提交前重算变更和报名影响，已改变须重新预览 |
| activity.cancel | activityId、W、V、取消专用 reviewRef、同上适用的 F | cancelled。核对页返回无副作用。确认后旧卡展示“活动已取消”，不开放改答、报名、重新分享或恢复 |

- 仅发起人可操作，使用服务端当前时间裁决，检查原截止和新时间均在未来。发起人仍有原家庭权限时必须同事务同步原组织安排的公开事实，不能通过省略 F 跳过。当前家庭不符先回原家庭核对。确已失权时仅允许再次预览后管理公开活动，不回传原家庭信息、不换家改写。取消状态由所有目标读取时立即生效。
- 改标题或说明保留人数。日期、时间或地点变化时显示本人上次确认值与最新值。待重新确认者可确认、改人数或拒绝。家庭待更新单独提示。到集合时间显示“报名已结束”，保留最后报名统计，取消优先。
- 发布绑定原任务时检查原有提醒，若不满足活动条件则在预览中提示，发布时使其失效。家庭活动任务或个人日程的提醒操作沿用 reminder.options / enable / disable，新增 personalId 严格互斥分支。家庭按 001 核对实际绑定负责人，个人限本人。两者均须有效报名、本人有效关联、日程已更新、未完成、时间有效。手机日历用一次性导出，微信单次提醒需本人另点授权。仅改标题或说明保留原提醒。改日期、时间或地点以及取消、退出、失权、改派、完成立即失效。抢占和发送前复核当前活动及关联版本。过期任务不发送，结果未知不重发，恢复须重新选择。旧日历提示自行修改或删除。
- 涉及临时交接时验证活动与目标状态、授权时的安排版本和 003 指针。关键变更前列明失效，变更后旧说明与回报立即关闭，需要时显示「待重新安排」。当前没有真实安全校验能力时不开放相关交接。已存在有效交接却无法安全失效时，阻止将该任务绑定为组织安排。

## 幂等和异常

网络失败只保留当前输入并提供手动重试。写入结果未明时先核对，不做离线队列、后台自动补交或持续重连。

W 每个动作独立，重试同号同载荷。核权后命中回执返回当前投影，载荷不符 IDEMPOTENCY_CONFLICT。过期通过业务唯一键和版本重新查证。两设备同版改答有分歧返回 STALE_VERSION，保留输入，展示已保存结果，交用户决定。旧页面越过截止、改期、取消返回 REQUEST_CHANGED 并刷新。提交超时 CHECK_STATUS，先从 activity.status 核对，确认未执行才续做。越权 FORBIDDEN、错卡 LINK_UNAVAILABLE、无效人数 INVALID_INPUT、缺模板 REMINDER_UNAVAILABLE，均不得覆盖已有成功状态。
