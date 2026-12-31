# 005 数据模型与生命周期

[需求](spec.md) · [输入和对话](contracts/chat.md) · [业务动作](contracts/actions.md)。下文为拟议字段，既有类型以 [contracts 源码](../../packages/contracts/src) 为准。ID 遵循 common.id，新增外部输入 ID 限 1–100 个字母、数字、下划线或连字符，draftRef 仍按现有 128 上限。版本为非负安全整数，成员代次至少 1。日期为真实 YYYY-MM-DD，时间 HH:mm，业务时区 Asia/Shanghai，过期用可信时间戳毫秒。

## 一、端内记录

| 实体与键 | 字段和约束 | 可见性与寿命 |
| --- | --- | --- |
| Scope | actorId、familyId、membershipGeneration 来自 session.open，另有本地 sessionEpoch 在切换、登出、重开时递增 | 仅做比对，不能授权。异步回调携带发起时的 Scope |
| Conversation | conversationId、scope、turnSeq、cardIds、focusCardId?、pendingChoice?、scrollAnchor? | 仅本次会话。新对话清空引用和歧义选择 |
| Turn | turnId、seq、state、quotedCardId?、baseEditRev、parts[]。每个 Part 有 partId、order、kind=text/image/voice、attempt、status、临时输入及证据范围 | 输入、语音转写、附件、回复文字及定位片段仅内存。一次处理完成即释放附件。原文离开会话清空 |
| ChatCard | cardId、conversationId、kind=home/list/activity/help、title、editRev、typeOrigin=user/inferred、rows[]、hints、preparation?、plans、issues[]、bindings、proposal? | 每个独立目的 1 张。当前页可合并业务投影，写本机前只取下述允许字段 |
| CardRow | itemId、kind、title、date?、time?、place?、candidates?、scope=home/public、manualFields[]、origin、fieldRev。删除项另记 tombstones[] | 一卡内 ID 唯一，新增行生成新 ID，不允许 prep_ 前缀。改标题、编辑、重排保持 ID。删除标记只存键 |
| ActionStep | cardId、step、operationId、targetRef、baseVersion?、status、resultRef?、lastCode? | 按动作分步，仅保留不含公开访问令牌的定位信息。每次新意图生成新操作号 |
| RecentCard | schemaVersion=1、scope 三元组、conversationId、cardId、kind、标题摘要 title、日期 date、updatedAt、expiresAt、bindings、待核对步骤 steps、可选 draft | 本机按三元组分区，索引按最近编辑或执行时间倒序。每张卡独立过期，不因阅读或同会话其他卡更新续期 |

**草稿约束**　每卡 1–30 行，手动编辑中的空卡不可执行。标题 ≤80 字，事项及地点各 ≤120 字。conflict 的 candidates 至少两个不同值，与已选 time 互斥。每卡 hints 引用行键，传入 preparation.preview 时按当次排序映射回下标。最多 24 条建议按 actionKey 去重，阶段 before/departure/during/after，状态 kept/edited/ignored/removed。上述建议对应 PreparationDraft.decisions 中的 Suggestion.actionKey、Suggestion.phase 和 Suggestion.state。复用 [preparationSchema](../../packages/contracts/src/preparation.ts)，私人建议和孩子偏好永不升级为公共行。

**历史白名单**　draft 仅存尚未提交的结构化标题、事实行、手改与删除键、已选准备项、私有时间及必要的本家孩子引用。只存事实短句，不以标题存放原始整段消息。已保存且无待改内容时移除 draft，按引用重新投影。活动专用称呼在公开预览时填写。绝不缓存原图、原声、原始文字、转写、完整聊天、名单、活动回复、接手说明、公开分享引用或密钥。恢复时先验证 session，再按对象验权，失败隐藏，不能靠本地历史回显他家资料。

**过期与清除**　从创建、本人编辑和执行中最近一次起算 30 × 24 小时，按最近可信服务时间校正，时钟异常先联网。启动、前台、读写前清扫，前台跨期定时清扫。应用未运行时无法承诺物理删除，首次恢复先清理再展示。切家清空内存，失权或重入新代次清除旧分区。删除记录同时失效本地写入令牌，迟到结果不能复活。空间不足显式提示本次无法留存，允许继续编辑。写入恢复键失败时不得在未知结果下重建。删除不调用业务撤销。

## 二、状态和合并

- **输入**　queued → processing → applied / needsChoice / failed / unknown / discarded。按 partId 和 attempt 去重，按发送顺序合并完成片段。失败项不阻塞其他卡。明确取消后的迟到回复丢弃。未知时不自动重复付费调用。
- **编辑**　editRev 在有效更改后递增。每字段保留最后修改版本。引用唯一且目标未变时仅应用指定补丁。手改、新删除或草稿转已保存后到达的老补丁进入差异核对。明确新更正只覆盖指定字段，其余保留。已保存对象只生成 proposal，带旧值、新值、作用域和预期版本，不能先改真实状态。
- **分组**　沿用 [activityGroups](../../packages/contracts/src/activity.ts)，原始行用于编辑，排序只影响展示。每个一级节点派生稳定 ActivityGroup.groupKey，子项不建 taskId。带不同截止、接送、日期或歧义的独立动作不折入集合。将 ClaimPlan 的 index 从当前一级行键即时换算，子项不接受计划或分工。
- **执行**　每步 idle → running → succeeded / failed / unknown / stale。unknown 先查状态，stale 对照后重新确认。保存、发布、报名、入家和交接独立，不能用单一“完成”字段概括。bindings 可并存 sourceId/revision、copyId、taskId、publicationId、activityId、requestId。以各自授权后的服务端版本为准。

## 三、云端沿用和增量

按现有 [orange_schedule 适配](../../cloudfunctions/family/core/sdk.ts) 的 key(type, ...parts) 定位，新增记录均有 kind、id、version 或明确不可变键。客户端禁止直读库。下表的行映射和反馈由清单业务维护，005 仅消费允许返回的结果。Publication、SnapshotMap、FamilyCopy、CopyMap、FirstClaim、ChangeReview 的字段和实现分别见 [004 数据模型](../004-activity-invitation/data-model.md) 第 3 节及 [004 任务](../004-activity-invitation/tasks.md) US6、US5。

| 对象 | 键和字段 | 约束与变更 |
| --- | --- | --- |
| Upload、ParseGuard | Upload 复用 uploadId 的本人一次登记，绑定 actorId、mediaKind、partId、due。ParseGuard 按 actorId + operationId 抢占，绑定 action、partId、attempt、startedAt、due | 登记 5 分钟，识别防重 24 小时。保留 kind=parse、state=pending、due 以兼容维护扫描，另设 outcome 表示状态。只存枚举、计数和随机键，不存输入、转写、识别结果。完成释放媒体登记，失败重扫 |
| UsageWindow | 环境 environment / 主体 actorId + 通道 channel + 时间窗 window，reserved、used、limit、due | 服务端配置总量及个人预算，抢占识别号时同事务预留。结果未知按已用处理。窗口结束按 due 清理。统计只出匿名用量 |
| Source、DraftLink | 沿用 sourceId、authorId、homeFamilyId、generation、revision、reviewedItems、preparation。DraftLink 用 authorId、homeFamilyId、membershipGeneration 和 sourceId 关联首次保存的 chat_ 前缀随机 draftRef | 仅本人同家同代次。每卡独立来源，微信 AI 原 draftRef 不改。已保存来源只含用户核对后的业务字段。首次自用和先发布后自用复用同一来源 |
| Publication | sourceId + sourceRevision 唯一激活记录，publicationId、authorId、snapshotId、activatedAt、feedbackMode=firstClaim/legacy | 并发发布同版只激活一个引用。未发布预览按原 24 小时失效。继续分享取已激活版。历史无告知默认 legacy。公开内容仍按 publicList，不附映射 |
| SnapshotMap | snapshotId → sourceId、revision、逐项 stableLineKey、公开事实与节点角色 | 仅服务端。发布时从核对行生成，过滤私有行后保存与 publicItems 的对应。保留源行身份，已删 ID 不复用，合成一级节点和同一事实的子项分别用 group/check 角色 |
| FamilyCopy、CopyMap | 现有 copyKey(familyId,sourceId)。附 copyId → firstSnapshotId?、appliedSnapshotId?、appliedRevision、mapVersion、lines[] | 首次采用版只写一次。自用可无快照。每行存 stableLineKey、role、taskId、checkItemId?、上次采用的公开基线和本家保留选择。子项的 taskId 指向父项。同一来源不同版本仍只一份副本 |
| FirstClaim | sourceId + 接收 familyId 唯一，firstSnapshotId、首次领取者的本次 alias?、ordinal、claimedAt | 仅新告知且非发布人自用的家庭。creating 时冻结本人、代次、告知版本和称呼，ready 同事务落一次。无称呼用序号。同名分开，重领和更新不改变首领。仅投影给有权原发布人 |
| Receipt | 既有 actorId + familyId + operationId，command、payloadDigest、generation、resultId、expiresAt | 24 小时，重放先验权，载荷变更返回 IDEMPOTENCY_CONFLICT。过期以业务唯一键和当前版本恢复，不能假定未执行 |
| ChangeReview | 对照时生成短期 reviewRef，绑定操作者、家庭、代次、copyId、基线与目标版、受影响行的版本向量、差异摘要、due | 仅本人，建议 10 分钟。确认时重算，过期可重看。仅存版本、键和比对摘要，确认后失效，维护清理。重放先读成功回执 |

正文不得进入回执、异常或日志。对现有来源和副本新增映射须使用旁表或同步升级严格 schema，不能直接向现有 publicList 塞字段。新使用量及核对记录为 maintenance 增加到期扫描，按 kind/state/due 分页复核删除。来源、快照、首次领取和日程随各自业务有效期管理，清除本机聊天不删除业务历史。列表按本人授权后的发布版本、领取序号或时间加唯一键游标分页，每页 20 条，禁止全量扫库再由页面筛选。

## 四、004 与 003 的引用边界

以下约束由对应业务拥有，005 不另建报名名单、个人日程或交接表。名称为对接约定，实际结构随 004 单独设计。

| 业务 | 唯一性与状态 | 对话可读范围 |
| --- | --- | --- |
| 活动 | activityId，首次发布按组织者与创建卡的稳定业务键去重，绑定已保存的组织安排。version 管编辑，arrangementRevision 仅日期、时间、地点变化时推进。预览 → 开放 → 截止或取消 | 持卡人见公开详情和总人数。组织者可管理，不自动报名。组织者身份不带原家庭写权限 |
| 回复 | activityId + actorId 唯一。alias、adults≥1、children≥0 为参加时整数，拒绝时计数为零，含本人。responseVersion、confirmedRevision。确认版落后时参加转待确认，拒绝保留 | 本人可看本人回复。发起人看活动称呼、状态和人数，不得获知同行者。仅选择时在本机展开他自己的家庭名单 |
| 活动日程关联 | activityId + targetKind + targetId 对应唯一安排，按回复者另记关联和加入时代次。targetKind 为 personal 或 family。加入和解除不改变报名 | 组织家庭、个人日程不计接收家庭数。多份回复可关联一家，最后一条有效关联移除后才减一。待更新仍计关联。发起人只看是否加入及去重总数 |
| 单项帮忙 | 复用 taskId、requestId、detailsVersion、responseVersion、handoffVersion。响应、核实、确认分开。一件事至多一位有效接手人 | 按 [003 契约](../003-share-task/contracts/handoff.md) 分开摘要、核实信息和短期说明。卡片不缓存授权资料 |

**锁与一致性**　家庭写走 ctx.write 的锁后复核。004 跨家庭报名按活动版本串行裁决，不能只锁各自家庭。凡同事务涉及活动及家庭均按活动、家庭、其余业务键固定顺序取锁，锁后复核资格和版本。变更先推进活动版本，让旧回复立即退出有效人数，日程读、提醒发送和交接访问须核对最新状态，不能等后台同步才失效。原有家庭移除流程与活动索引需协调，统计时排除无效代次。对话查询只消费当次有权投影，读取失败返回未知。
