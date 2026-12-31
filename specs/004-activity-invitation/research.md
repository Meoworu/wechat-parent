# 004 技术调研与取舍

2026-12-30 · [需求](spec.md) · [005 动作契约](../005-chat-to-cards/contracts/actions.md)。以下结论来自代码与文档核对。实际云并发、微信送达、真机与首次用户试用须在实现后验证。

## 1. 三种动作如何共享一张卡

**决定**　005 负责文字、语音、图片、手填、意图改判、卡片和恢复步骤。004 提供活动服务、收卡页面和发布人反馈。复用 001 的来源保存与领取。邀请先定位已保存的一级安排，发布任务允许跳过自用，收卡回复只依赖微信调用身份。

**理由**　[身份和家庭服务](../../cloudfunctions/family/core/cloudbase.ts) 已区分 identity、session、access。session.open 会为首次使用者准备默认家庭，个人回复直接用 identity。家庭选择和发布人身份不能互相替代。[现有 activity.ts](../../packages/contracts/src/activity.ts) 负责按时间分组，新增 invitation 契约另命名。

**比较**　从每个群创建一场会拆散回复。以标题查重会合并同名不同日期的活动。公开卡直达详情，避免把私人对话带给收卡人。客服转待办保持独立，微信 AI 沿用[接力](../001-family-schedule/contracts/wechat-ai.md)，不二次解析。

## 2. 微信转发与两种提醒

**决定**　沿用 [share.ts](../../apps/miniprogram/src/services/share.ts) 和静态封面。仅在有权分享的公开预览中展示微信转发按钮。先确认发布，得到有效引用后由本人点分享。活动可再次进入公开预览，卡面只列活动类型、标题、集合时间和入口。私页隐藏转发菜单，无有效引用时回退 safeCard。

**理由**　[微信 Page 类型定义](https://github.com/wechat-miniprogram/api-typings/blob/master/types/wx/lib.wx.page.d.ts#L223-L229) 的默认图可能取页面截图。显式提供 title、path 和 5∶4 imageUrl，避免对话、名单或私人安排出现在截图中。微信面板关闭不证明送达。用户持有旧摘要仍需联网看最新活动。

**比较**　不从含名单的页面直接发卡，不依赖群身份。复用 [CalendarWriter](../../apps/miniprogram/src/services/calendar.ts) 与 [现有微信适配](../../apps/miniprogram/src/services/collaboration.ts)，按[手机日历](https://developers.weixin.qq.com/miniprogram/dev/api/device/calendar/wx.addPhoneCalendar.html)和[订阅消息](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/subscribe-message/wx.requestSubscribeMessage.html)分别授权。成功写日历只记录本人需复查的标记。个人目标独立校验，不能传假 familyId。模板缺失或权限拒绝不阻塞报名。

## 3. 如何保证多群并发和统计一致

**决定**　沿用 orangeFamily 与 PG Document。活动编辑版本、重要安排版本、回复版本、统计版本分开。活动写先在服务端按文档竞争同一活动，再锁本次目标家庭。事务内按已知键读写，旧贡献换新贡献，改期只推进安排版本和汇总。已有回复按确认版判断是否有效。

**理由**　[CloudBase 事务文档](https://docs.cloudbase.net/database/transaction) 说明事务使用快照、写冲突可能终止，当前限制为 10 秒、事务内按 doc 操作。项目 [SDK 适配](../../cloudfunctions/family/core/sdk.ts) 已有家庭锁、唯一插入与重试，[来源更新](../../cloudfunctions/family/sources/commands.ts) 已用原子递增后校验。新增活动锁与版本竞争须用现有 wx-server-sdk 和独立测试环境验证，不能把文档示例当作 PG 实测结果。

**比较**　只锁家庭挡不住两家同时改答。逐个家庭同步写容易超时，且会越过接收家庭确认。活动回复和报名总数同事务生效。目标日程、提醒、交接每次用当前活动和成员资格判断。后台清理不参与权限判定。

## 4. 家庭计数与页面刷新

**决定**　家庭数基于本人明确关联。改答不参加时递增该回复的关联代次，失权时成员代次失效，旧关联立即无效。发起人读统计按活动索引分页取候选关联，仅在服务端分批核验有效回复及成员代次。两次核对统计版本与相关家庭资格版本，不稳定时重读或显示暂不可查。公开人数直接读活动。

**理由**　[家庭查询](../../cloudfunctions/family/tasks/commands.ts) 使用 viewRevision 短路，跨家改期与个人退出未必触发它。增加活动相关版本摘要。前台发起人详情约 2 秒串行刷新，隐藏停止，出现错误退避。验证 20 次中至少 19 次在 5 秒内更新，同时记录请求量和读数。

**比较**　原 query 使用 skip 汇总所有页，不适合并发名单。补复合索引和稳定游标。避免客户端直接订阅数据库或给家庭写入反向活动锁。大群若无法在预算内验证，独立标为不可用，不拿部分页数作总数。

## 5. 领取如何保留首次版本和既有进度

**决定**　[公开投影](../../packages/contracts/src/public-list.ts) 继续过滤家庭信息。补服务端行和分组映射，按来源版本登记唯一激活。首次领取沿用[分批构建](../../cloudfunctions/family/copies/materialize.ts)，在 ready 事务分配同版序号并落首次记录。接收家庭后续采用的版本另存，旧卡不追补反馈。

**理由**　[现有开卡](../../cloudfunctions/family/copies/claim.ts) 的 visit 只能表示曾打开。现有预览可以生成多个引用，公开投影去除 itemId，副本可能使用 row-i，ready 还会清除 items 和 groups。必须在投影和清理之前保留内部映射。

**比较**　按访问、每次点击或最终版本统计都会失真。跨版本依据行号或标题会错配重排、同名和合成的一级待办。采用旧公开值、本家当前值、新公开值三方对照，无法唯一匹配交给家长逐项核对。

## 6. 变更与失效如何共用已有机制

**决定**　接入 [002 变更契约](../002-family-agent/contracts/preparation.md) 与 [003 交接契约](../003-share-task/contracts/handoff.md)。确认前列出失效影响，确认事务重验父项、子项与手改，原位更新。改期需分开确认参加和更新日程。微信提醒登记、抢占和发送前重验。

**理由**　当前 preparation.apply 用于首次准备建议。子项打卡有独立 doneVersion。现有 [发送扫描](../../cloudfunctions/maintenance/reminders.ts) 已有两次核验和 unknown 处理，还需加入活动条件。微信受理后的消息无法由本地事务回收，交付前实测最后核验与发送之间的竞争窗口。

**比较**　覆盖整份副本会丢失打卡。仅刷新页面无法撤销旧授权。002 第 7C 轮的更正命令、003 第 8 轮的真实交接仍待开发，分别共用一套实现。缺少安全失效能力时阻止受影响的变更或交接，保留无冲突路径。无新增服务、模型请求或自动提醒。
