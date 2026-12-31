# 001 · 家庭日程数据模型

## 归属与取值

所有 ID 由服务端生成或核验，昵称不是身份。所有家庭记录含 familyId、version、updatedAt。
存储时间点用 UTC，日历解释与分组按家庭时区，默认 Asia/Shanghai。
只有日期或“晚上”时保留原精度，不编造时刻。每个家庭的任务界面均从已授权的本家记录构建。

| 记录 | 核心字段 | 约束与索引 |
| --- | --- | --- |
| accounts / families | actorId、可信 AppID 与 OpenID 映射、最近家庭，familyId、timezone、ownerId、viewRevision | 同应用同用户唯一。首位家长按需创建个人家庭，只有有效成员才能切换 |
| memberships | familyId、actorId、role、state、caregiverId?、membershipGeneration | 家庭和账号唯一。owner 管理成员，member 可协作。移除后立即失权，保留失效关系的最近代次供 003 核验，再加入时递增 |
| caregivers / children | caregiverId、label、displayName?、memberRef?、avatar?，childId、nickname、state、avatar? | 独立稳定 ID。默认爸爸妈妈仅为称呼，可改名或移除。管理者可把本人绑定到已有称呼。孩子不能作为照护账号 |
| invitations | inviteId、familyId、caregiverId、refDigest、expiresAt、state、acceptedBy? | 单次、按称呼定位，邀请不包含家庭任务。接受、撤销和过期互斥 |
| sources | sourceId、authorId、homeFamilyId、revision、reviewedItems | 仅整理人可访问。每项有 itemId、事实、确认状态和公开范围。不存聊天原文或原始截图 |
| class_snapshots | snapshotId、sourceId、sourceRevision、refDigest、publicItems、state | 不可变发布版本，一来源多快照。仅公开已核对字段。分享引用唯一，旧卡内容不随新版本改变 |
| family_copies | copyId、familyId、sourceId、snapshotId?、state、cursor、itemCount | 家庭和来源唯一，状态 creating / ready。首次领取固定内容版本。自用与本人领回共用来源 |
| tasks | taskId、title、copyId?、sourceItemId?、localItemId、sourceFacts?、childId?、homeSchedule?、done、doneVersion、handoffId? | 按家庭、分组日期、稳定次序查询。标题去空白后非空。按下文的归属键去重，同名可独立存在 |
| reminders | reminderId、taskId、actorId、assignmentVersion、fireAt、templateKey、state、generation、attemptId? | 仅当前已加入负责人可开。按状态和 fireAt 索引，任务与提醒代次唯一 |
| temporary_uploads | uploadId、ownerId、objectRef、expiresAt、state、attempts | 上传前登记清理记录。仅本次解析可读，禁止公开地址，完成后删除对象和记录 |

任务复用 [002 的分工字段](../002-family-agent/data-model.md)，包括 plannedCaregiverId、responsibleCaregiverId、
assignmentState、assignmentSource、assignmentVersion、manualLock、temporary。交接只引用 [003 的 handoffId](../003-share-task/data-model.md)。
头像按成员或孩子 ID 保存在名单中，省略时由称呼匹配默认形象。本地模拟仅保存预设标识或重绘后的 JPEG 缩略图。家庭界面按需读取当前头像，任务、分工记忆和分享快照不保存照片。

家庭任务、公开快照和外部帮手说明有独立返回类型。任务不得反向复制到班级卡。

## 从通知到家庭副本

1. **输入与编辑**　原文保留在当前编辑会话，返回核对页不丢失。截图上传前提示遮挡，先登记归属与过期，
   识别完成或失败立即清理。上传中断、删除失败由维护作业补偿。退出后清空输入。保留已核对的结构化事项供后续分享。
2. **公开版本**　来源在首次保存或预览时建立。公共字段仅含活动标题、事件日期与时刻、地点、截止要求、物品和事项。
   检查标题及自由文本中可见的家庭称呼、个人信息并提示用户修改或排除。禁止把对象中其他字段整体透传。
   同一版本预览和落地共用同一份内容。返回编辑会使当前预览凭据失效，不改动已发卡片。
3. **自用或领取**　自用取自己的核对内容含仅本家行，外部领取取对应公共快照。两者都由服务端解析 sourceId。
   先按家庭和来源定位唯一副本。已存在直接返回，不能重建任务、重跑 Agent 或覆盖编辑。首次创建时复制事实，
   分工只询问本家 002。不同版本同时首次领取以首个提交的快照为准。
4. **事务与恢复**　小清单按确定的文档 ID 在短事务中新建副本和任务。大清单先持久化固定输入和 creating 记录，
   按游标以同一批次 ID 分批写，批次和游标同事务提交，已完成行不重算。超时可续建，ready 前不计入首页，
   重试请求返回进度。中断时不提示成功。读取另一家庭的副本编号一律拒绝。

## 日程和成员

- 副本内的待办以 (familyId, copyId, localItemId) 唯一，服务端核实副本归属。仅来源行保留老师事实和来源行 ID。
  独立待办以 (familyId, localItemId) 在独立范围内唯一，省略副本、来源行与来源事实。两种归属不可互换。
  每次新增生成稳定的随机 localItemId，重试沿用。仅首次写入调用分工，重复提交先校验归属和原操作，不覆盖已有任务。
  独立待办只存在本家，可主动发起 003 单项帮忙。它不生成来源、公开快照或领取记录。

- homeSchedule 记录本家日期、时刻或时段，sourceFacts 保留老师的期限与集合要求。
  分组优先本家日期，再用对应通知日期。没有可靠日期归“待确认”。已过期未完成项单列。
  今日件数只数当前筛选日的未完成任务，空日期不计入。勾选不改稳定次序。
- 接受一份有效邀请只绑定一个照护人。由受邀人填写称呼 displayName 后确认加入，保留家人原有 label 和分工。
  仅按邀请绑定的 caregiverId 与当前账号建立关系，同名称呼不参与匹配。接受前说明可见全部孩子日程。过期、撤回、已使用即不可再次绑定。本人重试只返回当前成员关系。
  管理者可撤销邀请或移除成员。加入新家庭不迁移原家庭记录。
- 移除称呼或孩子立即使相应引用无效，待办显示未指定，保留任务及进度，不能删除管理员身份。
  移除成员时先让成员关系失效，撤回关联提醒、002 规则和 003 授权。
  大量引用分批清理时，所有读取和执行都以当前成员、孩子、照护人状态为准，不等后台跑完才生效。

## 共用事务与同步

沿用 002 的 command_receipts 和 agent_controls。每次写先核验身份与版本。同一调用者重放同一操作号，
只返回仍有权查看的当前结果。同号不同参数拒绝。版本竞争时重新读取，最多重算两次。
事务外查候选，事务内按文档 ID 验证权限和最新版本。影响分工的写同时推进 agent_controls.revision，
所有影响待办可见结果的写同时推进 families.viewRevision。取数前后版本变化则重新加载。家庭版本仅反映写入，跨日和筛选变化即使版本相同也重新取数。

打卡写目标值 done 及预期 doneVersion。状态已一致可返回当前结果；旧版本且目标不同则提示刷新。
只有实际变化才推进完成版本。完成时同步使提醒和活跃交接失效。撤销只恢复未完成，不复活已结束的提醒、授权或旧交接。

## 微信单次提醒生命周期

下列状态和取消规则仅用于微信提醒。手机日历事件由负责人自行管理，添加到日历不创建 reminders 记录，也不改变家庭任务的次数。

只在负责人本人同意指定模板并成功登记后创建 scheduled。选择时间须在未来且不晚于任务时刻。
调度器按到期时间查候选，短事务核验本人仍有效、任务未完成、时间和分工版本仍匹配，
并独占本次 attemptId。发送前复核取消与最新代次，失效转 cancelled。
每次平台调用在事务外执行，成功只记 accepted，明确失败标 failed，发送结果不明标 unknown 并禁止盲重发。
中断后超过发送窗口不补发过期提醒。已交给微信的消息无法撤回，通知内容仅含通用提示，打开仍需查权。
改时、改派、退出、完成、关闭均使旧代次失效。不替新人开启，不因撤销打卡再次消费授权。

## 微信 AI 草稿与家庭来源

| 对象 | 核心字段 | 存放与生命周期 |
| --- | --- | --- |
| 卡片接力数据 | schemaVersion、draftRef、createdAt、notice、dateHints? | 技能为一次生成创建随机引用与生成时间，放入 [handoff](contracts/wechat-ai.md)。不携带成员和家庭编号 |
| 待接力页面 | pageId、path、payload、receivedAt | 主包内存按页面实例匹配，一次取走。待匹配数据建议 60 秒回收。页面卸载丢弃未保存内容，登出和切家清空 |
| 核对会话 | draftRef、actorId、familyId、membershipGeneration、reviewedItems、revision、各步 operationId | 仅当前核对页持有，账号、目标家庭及代次来自会话。编辑只改变本页，保留各行稳定 itemId。相对日期提示不写入公开字段 |
| 已保存来源关联 | draftRef、authorId、homeFamilyId、sourceId、membershipGeneration | 首次明确保存或预览时，和私人来源同一事务建立。按应用、作者和 draftRef 唯一。先核当前身份及原家庭和代次，再返回来源。与来源同生命周期，不另存草稿正文 |

- `draftRef` 在原子接口执行时生成并随同一结果复用，页面重开不能重新生成。仅用于关联，不能授权。
  另一次主动整理即使文字相同也允许创建新草稿。平台重新执行且无法关联时不按标题猜测合并。
- 未保存 → 核对中 → 已保存来源 → 副本创建中 → 就绪。仅预览可止于来源，未点加入就不领取。
  已存来源重开从服务端恢复，后续修改按版本更新。已有副本只查看，不把旧卡事实重新写入。
  已保存来源的家庭不匹配或成员失效时不得读取。未保存前不创建跨设备关联，离开当前会话丢弃修改。
- 过期建议以生成后 24 小时为未保存候选的使用上限，跨家庭当地日期时相对日期必须重新核实。
  时间戳只用于体验提示，权限始终从服务端检查。已保存内容按来源读取，不因本地候选过期而删除。

## 未来的家庭订阅

仅供后续设计评审。以下记录和执行逻辑均不在首版落库或启用。现有 `memberships` 只表达家人关系。

| 预留对象 | 归属与关键字段 | 不变量 |
| --- | --- | --- |
| 订阅权益 | familyId、benefitKey、version、validFrom、validUntil、state、policyVersion | 每家每种权益一个当前版本。服务端时间位于左闭右开有效区间且状态有效才享受权益。到期或撤销恢复免费规则，原有清单保留 |
| 购买凭证 | provider、transactionId、payerId、familyId、effectivePeriod、state | 渠道交易唯一。仅服务端验真后更新权益，重复通知不叠加，乱序或退款按有效交易重新核对。限制购买明细可见范围 |
| 家庭用量 | familyId、feature、periodId、limit、reserved、used、version | 同家全部有效成员共用。周期边界由服务端策略确定，免费家庭同样按家庭计算。按周期和功能唯一 |
| 用量明细 | familyId、actorId、membershipGeneration、feature、operationId、periodId、state、attemptId | 业务键为家庭、账号、功能与操作号，不含周期。首次预占锁定周期和参数摘要。仅存必要标识与计数，无原文和图片 |

1. 拟在自有模型解析前校验成员和权益。单事务检查 `used + reserved < limit`，登记明细和预占。
   模型调用在事务外执行。成功且结果可用只结算一次，明确失败释放。超时未知先核对原请求，禁止自动重调。
   对账截止仍无法确认则释放预占并终结该次请求，迟到结果丢弃。跨周期重试查原明细，不占新周期。
2. 使用 002 回执识别同号冲突，明细在普通回执过期后仍能防重复结算。移除或重新加入时拒绝旧会话和旧结果，
   后台仍对原明细完成结算或释放。仅登记称呼、待接受邀请、临时帮手和其他领取家庭均不共享。
3. 未来分入口统计自有模型成功次数、失败和额度拒绝，区分预览、保存、领取。微信 AI 直接传入可核对的草稿、
   手填、重复打开、打卡和日历操作均不消耗自有模型额度。查询失败时仍允许手动整理、访问已有日程。
