# 公开待办的首次领取与更正

[001 家庭命令](../../001-family-schedule/contracts/family.md) · [002 变更](../../002-family-agent/contracts/preparation.md) · [003 交接](../../003-share-task/contracts/handoff.md) · [005 动作 §3–4](../../005-chat-to-cards/contracts/actions.md)。沿用[活动接口](activity.md)的信封和 F、W、V。以下为同一组服务扩展，005 在对话卡消费，004 在收卡页和发布记录消费。

## 1. 发布、告知及查询

| 命令 | 输入 | 服务端结果与权限 |
| --- | --- | --- |
| source.save | F、W、已核对来源，更新带 sourceId 和 revision | 仅本人同家庭同代次。编辑沿用原来源、既有行键。修改公开内容产生新版本，禁止将家庭行改成公开行 |
| class.preview | F、W、sourceId、V | previewRef、list。按 projectList 输出公开要求，另存内部 SnapshotMap。核对后才可激活，无须自用 |
| class.activate / class.cancel | F、W、previewRef、V | 激活重验归属、当前来源版、有效期与公开投影，返回胜出 classRef 和 publicationId。取消只关闭未激活的本次预览 |
| class.open | classRef | 保持 list、claimed。只显示该版公开内容与有权的本家标记，无名单、家庭差异或最新版本透传 |
| class.claimInfo | F、classRef | 按当前接收家庭及成员代次查本家，无需原作者身份。state=new / creating / current / newer / older、feedbackMode、disclosureVersion?、可操作步骤，已有副本时返回本家 copyId。newer 表示打开的卡较新 |
| checklist.claim | F、W、classRef、plans?，新告知型首次领取带 disclosureVersion、alias? | copyId、state=creating/ready、alreadyClaimed。另保留 sourceId + V 自用分支。旧客户端未展示新版告知返回 REVIEW_REQUIRED |
| class.publications | F、cursor? | 仅原发布人同家同代次，按来源返回本人已发布的版本摘要、publicationId、可重发引用、该版首次领取数和来源合计、nextCursor?。旧版未统计显示“未开启领取反馈” |
| class.claims | F、publicationId、cursor? | 同上再验来源与快照。仅该版首次领取总数、rows[{ordinal,alias?,state=claimed}]、nextCursor?。禁止泄露领取时间、其他版本采用情况或身份键 |
| card.resolve | F、draftRef / sourceId / copyId / taskId 四选一 | 归属校验后给出本人或本家可见的引用、版本、阶段、可恢复步骤。不能用分享 ref 换私有来源，名单独立查询 |

同来源同版并发预览按唯一 Publication 选一个引用。败方确认内容相同才可返回已激活引用，使用返回值发卡。转发到多个群仍是一版。分享路径保持 /pages/class/index?ref=… 和通用封面。对话删除后从「我发布的任务」重新授权读取。名单只表示首次领取过，绝无未领取者、是否完成或是否采用更正。

## 2. 领取的原子边界

1. 新版在「加入我家」旁显示“发布人会看到你的本次称呼和已领取状态”。称呼可改，去空后至多 16 字，未填写仅展示本次序号。不得取用头像、家人称呼或孩子资料。转发者没有额外权限。旧卡依原路径，缺失反馈模式视为 legacy。
2. 核对激活、告知和 F，锁接收家庭后按 copyKey(familyId, sourceId) 查找。首次冻结快照、告知版本、本人代次、称呼、一级行计划与操作号。原始行每批 4 条，续建用冻结目标和游标。已有 creating 时其他请求只能看进度，不可替换快照或称呼。本人从原告知上下文恢复。若原领取者仍有资格但设备中断，由本人从原卡按冻结信息续办。失权后原操作失效，由当前有权成员重新确认同版告知并接续，旧客户端不能代领。
3. 最后一批在同一事务内将副本置 ready、落映射、按版分配唯一 ordinal、写 FirstClaim、更新计数和家庭视图。用发布记录原子递增并核对，冲突整批回滚后重读。失败、只打开、作者自用、原发布家庭和旧无告知副本均不产生反馈。计数只从成功记录得出。已 ready 的再领只返回原副本，永不补建或改名。
4. 两家各自按本家生成建议。只允许一级待办分工，子项逐项勾选。家人管理与正式邀请另按 001 确认。领取不能代报名、代接送、代订提醒。授权和幂等失败沿用[活动异常契约](activity.md)，续建结果不明先查 class.claimInfo，不能用通用任务回执推断整份副本成功。

## 3. 新版核对

| 输入状态 | 界面及动作 |
| --- | --- |
| new | 直接领取当前打开的公开快照 |
| creating | 显示冻结版创建进度，完成后重新比对，不能混入另一版 |
| current | 仅「查看我家清单」 |
| older | 展示这张卡当时的公开事实，提示“我家已采用更新版本”，无回退操作 |
| newer | 本家有编辑权限者看新旧对照，左「暂不更新」，右「更新我家」。退出无写入 |

**preparation.changePreview**　F、copyId、目标 classRef。检查同一来源、已激活、目标版本严格新于本家已采用版。返回 reviewRef、copyVersion、mapVersion、基线、目标版、差异行、手改冲突、增删、分组变化和提醒及交接影响。原版与新版公开事实、本家当前值分别列出。自用更正采用 002 的独立提案分支，禁止拿接收方更正回写源清单。

**preparation.confirmChange**　F、W、V=copyVersion、copyId、reviewRef、decisions[]。逐稳定键和角色选择 apply、keep 或明示对应的本家目标。成功返回 copyId、appliedRevision、变更摘要、viewRevision。返回丢包先查本家状态，已采用同版只读返回成功。过期或版本冲突须重新对照，更旧不可回退。换家、成员移除或重入后旧核对失效。

- 匹配使用稳定行键和角色。合成的集合父项与首个子项即使来自同一行也分开。旧副本只在同版原始快照、游标和原行能唯一证明时补内部映射。禁止按跨版行号、相似标题或日期自动认领。映射未知需手动对应或保留，未解决不提交。旧版来源顺序无法证明时保留旧副本供手动编辑。
- 家庭锁后重读授权、激活、同来源、目标版本方向、copy.version、mapVersion 和影响集合。重算每个父项 version、detailsVersion、assignmentVersion、handoffVersion、doneVersion 及每个子项 doneVersion，任一变化返回 STALE_VERSION。复核核对人和期限。已应用同版的并发请求不得重复写。
- 仅更新确认过的未完成事项。保留原 taskId、子项键、已完成事实、私人备注、homeSchedule、分工、建议与勾选。新增按选择建一级或子项。删除可保留为本家项或明确停止未完成项，保留历史。拆并组、手改和无法对应的行须逐项确定，不转移既有责任。keep 推进已核对基线并保存本家差异。
- 重要时间地点改变时列出受影响的提醒、接送和临时交接，确认事务同步调用失效逻辑。普通分工不变，需重新安排时按 003 展示。已写日历只提示自行修改。未接通安全失效处理时阻止相关冲突提交。原子更新映射、已采用版和家庭视图，超时整笔回滚，禁止分批暴露半份更正。FirstClaim 和原快照保持不变。

**例**　A、B 从 V1 领取，C 从 V2 首领。A 确认将周三集合从 08:00 提前到 07:50，学校东门不变。周二 21:00 回执、家里 07:00 的准备时间、奶奶的分工和已勾的水壶不变。B 暂不更新，仍为 08:00。C 初始 07:50。老师只能看到 V1 两家、V2 一家，合计三家。
