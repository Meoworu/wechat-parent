# 001 · 家庭服务契约

模拟服务和云端共用命令、返回类型、错误码。写入均带 operationId，更新还带 expectedVersion。
同操作重试使用原号；新的选择用新号。身份由调用上下文提供，严禁依据前端角色授权。
仅家庭命令需要 familyId。卡片、邀请命令从用途匹配的随机引用查找，不接受前端指定来源家庭。

微信 AI 的 `draftNotice` 只生成候选项。本地模拟的来源查询及会话、保存参数见[接力契约](wechat-ai.md)。
后续家庭订阅计量单独设计，首版不改变 `notice.parse` 的计费行为。

| 命令 | 主要输入 | 返回与权限 |
| --- | --- | --- |
| session.open / family.select | 最近家庭或目标家庭 | 本人有效家庭及当前角色，首次个人使用自动准备个人家庭。卡片先展示公开内容，首次领取无需额外建家步骤 |
| caregiver.bindSelf | 本家未绑定的照护人 ID | 管理者在“我的家庭”可选“这是我”。只绑定本人，称呼已占用或存在待接受邀请时先提示核对，不覆盖现有绑定 |
| schedule.list | familyId、childId?、knownScope?、knownRevision? | 服务端核验成员和孩子，以家庭时区计算当天。返回 scope、viewRevision、分组与今日件数。仅 scope 和版本均相同可省略分组与件数 |
| task.create / task.edit | 创建传 localItemId、title、copyId?，编辑传 taskId 和变更字段 | 本家成员操作。省略 copyId 为独立新增，禁止附带来源字段。指定副本时先查本家归属。编辑不换归属，不更新公共快照。改时间、地点、孩子时在同事务触发 003 失效处理 |
| task.setDone | taskId、done、expectedVersion 对应 doneVersion | 本家成员设置目标状态，返回权威值及版本。003 回报共用完成逻辑 |
| upload.prepare / notice.parse | 本次文字或 uploadId、参考日期、时区 | 只认本人临时文件。返回 002 草稿白名单及待确认项。失败允许手填 |
| source.resolveDraft | familyId、draftRef、membershipGeneration | 只读。核对本人、原家庭与代次后返回 new 或 saved，已有副本附领取状态 |
| source.save | sourceId?、revision、核对事项及可见范围，AI 首次保存另带 draftRef 和 membershipGeneration | 仅整理人更新私人来源。家庭新增事项不能自动变成公开行 |
| class.preview / class.activate | 来源与版本、已核对的公开行 / previewRef | 仅整理人准备安全预览，确认时激活同一快照。无可用行或含未解决公开字段时返回 REVIEW_REQUIRED |
| class.open | classRef | 仅公开快照。本人是否已领取由当前家庭独立查询。统计其他测试账号实际打开，不公开领取家庭名单 |
| checklist.claim | familyId、classRef 或本人 sourceId、可选本家设置 | 校验目标家庭成员。本人私人来源仅限原家庭自用，跨家庭必须按公开版本领取。创建或返回唯一 copyId、creating / ready 和已领取标记 |
| family.roster / child.save / caregiver.save | familyId、称呼或昵称、可选目标 ID 和 avatar | 成员可查看，管理者增改或移除。区分账号与仅用于分工的称呼 |
| caregiver.avatar | familyId、caregiverId、avatar | 仅当前家庭的已绑定本人更换头像。保存时传预设或本机缩略图，null 恢复默认。名单编辑时省略头像保留原设置 |
| child.remove / caregiver.remove / member.remove | 对象 ID、版本 | 仅管理者，移除成员前说明影响。拒绝通过删称呼移除家庭管理员 |
| invite.create / invite.cancel | caregiverId 或 inviteId | 仅管理者。24 小时单次邀请，只发给本人，可取消重发 |
| invite.inspect / invite.accept | inviteRef，接受时填写本人称呼 displayName（去空白后 1–20 字） | 本人先见范围说明，明确接受后事务绑定并消耗邀请。失效或空称呼不返回家庭资料 |
| reminder.options / reminder.enable / reminder.disable | taskId、提醒时刻、授权结果与模板引用 | 仅本人当前已绑定且负责的任务。服务端重新核对适用模板、时间和分工，返回登记状态，不能代填收件账号 |
| operation.status | 原操作号及目标 | 本人核验提交结果。恢复前仍须具备目标访问权 |

### 家庭与分享的接口边界

- schedule.list 的 scope 包含家庭、孩子或全部、家庭时区、服务端本地日期。首次、切换或跨日时不传缓存条件，
  刷新时按当前账号、范围及请求序号接收响应。服务端发现日期变化即返回完整结果。
- task.create 可附孩子、本家安排和手选意向，独立新增未填日期时用家庭当天，标题去空白后为空则拒绝。
  同次重试沿用 operationId 与 localItemId，回执过期后仍按归属键去重。不能用重试更新任务或重新分工。
- [002 接口](../../002-family-agent/contracts/family-agent.md)负责 assignment.choose、assignment.confirm、
  assignment.undo、memory 与 policy 命令。task.edit 不接受直接覆写负责人、接手状态或规则。
- [003 接口](../../003-share-task/contracts/handoff.md)处理帮手回报。非成员不能调用 task.setDone。
- 班级卡落地为 `/pages/class/index?ref=…`，家庭邀请为 `/pages/invite/index?ref=…`。
  分享页预先准备不可猜引用、固定封面和安全标题，只有用户点确认分享时才激活引用。
  未激活或过期的引用不给内容。先到的接收者可重试。取消转发不丢草稿，不宣称已发出，不自动领取。
- 只有明确接受的模板可提交提醒登记。拒绝、模板缺失、结果不明或平台不可用显示“提醒未开启”，
  不反复申请。平台是否受理、用户是否收到分开记录，禁止推断已读。

### 样例

```json
{
  "action": "task.setDone",
  "familyId": "family-a",
  "taskId": "receipt-a",
  "done": true,
  "expectedVersion": 3,
  "operationId": "click-a-04"
}
```

```json
{"taskId":"receipt-a","done":true,"doneVersion":4,"viewRevision":18}
```

### 失败处理

FORBIDDEN 不透露其他家庭资源是否存在。LINK_UNAVAILABLE 提供返回我家入口。
STALE_VERSION 刷新后允许重新操作，IDEMPOTENCY_CONFLICT 拒绝同号换内容。
CHECK_STATUS 查询回执而非新建。MANUAL_AVAILABLE 保留输入。REMINDER_UNAVAILABLE 不影响打卡。
分享、日志与错误响应不得包含原输入、截图地址、家庭身份、任务分工或记忆内容。
