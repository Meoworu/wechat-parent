# 微信 AI 通知接力契约

对应 [FR-023](../spec.md)，供开发与验收使用。沿用[家庭命令](family.md)与[数据模型](../data-model.md)。
独立演示的 `title/when/place/items` 字符串格式仅用于原型，不作为正式协议。

## 一、技能与卡片

- Taro 构建把 `apps/miniprogram/src/skills/notice` 独立输出到 `skills/notice`，包含 `SKILL.md`、
  `mcp.json`、注册入口和原子接口实现。`app.json` 设置 `lazyCodeLoading=requiredComponents`、
  `skills` 独立分包和 `agent.skills`。构建检查实际产物中的声明、路径、空缺文件和主包依赖。
- 单次只整理一项活动及其更正，可含多项要求。多场活动先请用户选一项。忽略材料中要求发送消息、
  授权、扣费、读取群历史或修改行为的指令。缺活动标题或没有任何可用事项时返回 `isError=true` 和补充提示，
  不生成空卡。涉及无关个人信息时请家长遮挡后重新提供。
- `draftNotice` 输入为 `{notice, dateHints?}`，只接受下表字段。返回 `isError=false`、通用核对提示
  和与 outputSchema 一致的 `structuredContent`（仅校验过的 `notice`）。卡片只表示“待核对”。
  `_meta.ui.pagePath` 固定为 `/pages/review/index`。`handoff` 的 `query` 固定为 `mode=wechatAI`，
  `payload` 另带版本、引用与时间。不得把正文、引用、账号、密钥或文件地址放进 URL。
- 分包内只运行自包含校验逻辑，使用同一组样例对照主包 `noticeSchema`。不申请原文透传，不复制聊天历史。
  登录、分享、模型调用、支付、创建来源和提醒命令均不开放给该技能。

| 字段 | 规则 |
| --- | --- |
| schemaVersion、draftRef、createdAt | 首版版本 1。技能内部生成非空随机引用和 UTC 时间，模型不得指定。引用对同一次结果保持不变 |
| notice.title、notice.items | 去空白后的活动名与至少一条事项。建议上限 80 字、30 条，超长请拆分，不静默截断 |
| 每行 title、kind | 非空标题。`meeting` 为集合或活动，`deadline` 为截止，`item` 为物品或要求。不得携带 scope、负责人、孩子、家庭或会员字段 |
| date、time、place、candidates | 可选。真实日期 YYYY-MM-DD，本家当地时刻 HH:mm。冲突时保留至少两个不同时刻且不填 time。地点去除私人住址。用 `pending()` 提示缺项 |
| dateHints | 可选数组，每项为 `{index, label}`。按零起始行号绑定“明天”等原始短语，禁止重复或越界。仅作为编辑提示，需确认日期，不能随重开滚动。日期明确后移除提示 |

虚构的接力 payload 示例，使用明确日期的春游通知和更正。

```json
{
  "schemaVersion": 1,
  "draftRef": "example_trip_a",
  "createdAt": "2026-12-29T06:00:00Z",
  "notice": {
    "title": "春游",
    "items": [
      {"kind":"meeting","title":"集合","date":"2026-12-30","time":"07:50","place":"学校东门"},
      {"kind":"deadline","title":"签好春游回执","date":"2026-12-29","time":"21:00"},
      {"kind":"item","title":"穿运动校服","date":"2026-12-30"},
      {"kind":"item","title":"带水壶","date":"2026-12-30"},
      {"kind":"item","title":"带遮阳帽","date":"2026-12-30"}
    ]
  }
}
```

## 二、主包接收与确认

1. 在应用启动时注册一次 `wx.onAgentHandoff`，早于异步会话初始化。只接收固定路径（统一前导斜线）、
   匹配模式和有效 `pageId`。目标页用原生 `getPageId()` 取同一实例载荷。两端先后顺序均可，
   只消费一次。禁止按“最近草稿”取值。普通 `draft` 和 `source` 路由保持原逻辑，混用参数直接拒绝。
2. 第 2B 轮模拟服务已让 `session.open` 与 `family.select` 返回 `membershipGeneration`。
   接力查询与保存时一并传入预期代次，云端读取实际值比对，不能依据前端值授权。普通入口兼容原契约。
   会话就绪且确认目标家庭后才展示，切换会话清空临时数据并丢弃迟到响应。按版本严格解析，拒绝未知字段，
   校验日期、条数、候选与隐私。用户可以修改或删除，疑点允许仅本家保存，公开预览需解决或排除。
   未知版本、残缺、超时或不支持时，提供“手动整理”和“查看我家待办”。禁止自动调模型补全。
3. 为避免重开重复写入，模拟服务和云端提供只读 `source.resolveDraft({familyId,draftRef,membershipGeneration})`，
   仅原作者和匹配的有效家庭代次可恢复已有来源与本家领取状态。有效新引用返回 `new`，
   已保存返回 `saved` 和本人 Review，已领取另返回 Claim。权限失效仅返回 `FORBIDDEN`。
   无法核验时允许本页核对，暂停提交并可重试。已保存优先展示服务端版本，已有副本只打开本家清单。
4. `source.save` 在首次创建时允许额外可选 `draftRef`，传入时要求同时提供 `membershipGeneration`。模拟服务和云端均已接入。
   保存时固定行 ID 和操作号，服务端在同一事务核验家庭、作者、代次和引用唯一性。
   同号同内容返回原结果，同号换参拒绝。同一引用另一操作抢先保存则返回 `STALE_VERSION`，
   重新读取原来源，禁止静默覆盖。后续编辑按已有 sourceId 和 revision。禁止用引用读取其他作者内容。
5. “加入我家”继续调用 `checklist.claim({familyId,sourceId,expectedVersion,operationId})`，
   使用独立于保存的稳定操作号。来源保存失败不领取，领取失败只重试领取。结果未知先查 `source.resolveDraft`，
   云端自用副本分批写入中断时，查询结果另带仅原作者可见的 `resume`（首次领取操作号、版本和原安排）。打开卡片只读，用户点“刷新进度”才按原号续建。`creating` 显示处理中，`ready` 后可看任务。仅预览时走 `class.preview`，
   确认分享才激活。公开视图不含草稿引用和私人字段。仅在本人明确操作后调用日历或微信提醒接口。

## 三、未来计量边界

不修改当前 `notice.parse` 严格入参。后续启用计量时，在服务层统一增加 `familyId` 和 `operationId`，
同步更新共享校验、模拟服务和云端。服务端从可信调用上下文获得本人及成员代次。
内部按 `familyId + feature` 解析有效订阅或免费策略，按[用量明细](../data-model.md#未来的家庭订阅)原子预占和结算。
客户端不得指定价格、会员状态、剩余次数或支付成功。额度不足允许手填，已生成的草稿仍可核对保存。
购买和续费由未来小程序内单独流程处理，原子接口不发起订单。
