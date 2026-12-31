# 006 技术调研与决策

依据 [需求](spec.md)、[宪法 2.0.0](../../.specify/memory/constitution.md) 和工作区代码，2026-12-30。下文区分既有能力与计划变更。设计不需要新增服务或采购。

## 1. 第一次进入与本人身份

**决定**　首次引导只出现在新家庭管理员打开「我的家庭」并取得本人状态后。新增家庭时记待提示，关闭或跳过记录已略过。旧家庭缺字段视作已略过，始终可手动设置。绑定已有称呼沿用 caregiver.bindSelf，新增并绑定作为一次原子操作。

**依据**　[家庭初始化](../../cloudfunctions/family/core/cloudbase.ts) 已创建 owner 和未绑定的爸爸、妈妈。[家庭页](../../apps/miniprogram/src/pages/family/index.tsx) 已有「这是我」和 3 秒刷新。[名单命令](../../cloudfunctions/family/roster/commands.ts) 支持绑定，新增和绑定分开调用可能只完成前一步。

**取舍**　首页弹窗会打断记事和卡片直达。只记在本机，换设备会再次弹出。按称呼猜本人可能占用别人的原分工。

## 2. 分开处理指定邀请和通用邀请

**决定**　保留指定邀请的存储、路由与旧命令，新增只返回必要字段的开卡和确认命令。通用卡使用独立的邀请记录，提交后进入待确认。两条路径在真正授予资格时共用同一个入家事务。

**依据**　[现有契约](../../packages/contracts/src/invite.ts) 的邀请必须有 caregiverId，旧 accept 必填显示名，[收卡页](../../apps/miniprogram/src/pages/invite/index.tsx) 只理解 pending 和 accepted。现有 [路由](../../apps/miniprogram/src/pages/invite/route.ts) 仅接收 48 位小写十六进制引用，[分享封面](../../apps/miniprogram/src/services/collaboration.ts) 只表达家庭邀请用途。

**取舍**　给通用邀请提前建立空家人，会污染「仅分工」和自动分工候选。给原有 pending 增加可选身份并放宽旧接受条件，会让旧客户端误走接受。分开存储使旧版查不到通用卡，指定卡仍可重开。指定邀请由收卡人直接接受，私发提醒和及时取消只能降低误发风险，无法核实微信收件人是否就是预期亲属。

## 3. 审批、同名和并发

**决定**　按家庭串行处理占用、审批、撤回、接受、删除及到期。通用申请资料放在邀请自身，家庭只保存有效邀请索引。锁内用当前家庭和真实申请人检查是否已有申请，指定邀请也检查。审批只允许明确关联同名、未绑定且无有效指定邀请的记录，或新增可区分的称呼。

**依据**　[云端写入口](../../cloudfunctions/family/core/cloudbase.ts) 的 ctx.write 已含访问校验、家庭锁、版本回执框架。[现有邀请](../../cloudfunctions/family/invites/commands.ts) 在拿锁前读取邀请，受邀人通常也不在目标家庭。所有受邀写必须锁后重读邀请。账号的 familyIds 和当前家庭由多处整份写回，两个家庭并发批准时，仅锁其中一户会丢失另一边的更新。

**取舍**　复用 [事务适配](../../cloudfunctions/family/core/sdk.ts)，增加账号写锁并固定家庭先于账号。家庭切换、删除和入家遵守同一顺序。仅靠前端按钮防重无法覆盖不同设备。审批不切换申请人的当前家庭，申请人主动进入时再选家。

## 4. 作用域、授权与重试

**决定**　家庭侧命令走当前家庭和成员代次校验。受邀侧只凭引用定位，可信账号确认申请归属。提交中断先读邀请当前结果，再决定是否重试。已接受卡仅对仍在本家、原称呼且代次一致的本人有效。

**依据**　[云函数入口](../../cloudfunctions/family/index.ts) 要求带家庭编号的操作有对应会话。[写入助手](../../apps/miniprogram/src/services/write.ts) 的 operation.status 面向任务写入，已有 selectHome 可核对切家结果。[邀请回执](../../cloudfunctions/family/invites/commands.ts) 与家庭回执分开。

**取舍**　让未加入者先切家会循环依赖。直接返回旧成功快照会在删除后暴露过期权限。保留摘要与定位信息，按当前资格重建返回值，不把头像、明文引用、申请表放入回执。

## 5. 资料、页面与清理

**决定**　本人昵称、头像与管理员维护的称呼分开。沿用 [AvatarEditor](../../apps/miniprogram/src/pages/family/AvatarEditor.tsx) 和 [头像约束](../../packages/contracts/src/avatar.ts)，申请仅保存提交时确认的缩略图或预设。拒绝、撤回、取消立即清除申请资料，到期由读取规则即时隐藏、现有维护作业清理。未成功加入者不参与提醒和记忆。

**依据**　[维护入口](../../cloudfunctions/maintenance/index.ts) 已按到期时间回收多类记录，尚无通用邀请。现有 [SelectionSheet](../../apps/miniprogram/src/components/SelectionSheet.tsx) 具备遮罩、进退场和关闭兜底。现有 [邀请面板](../../apps/miniprogram/src/pages/family/invitation.tsx) 在模块级缓存路径，需避免切家庭后复用。

**取舍**　复用当前家庭页、收卡页和弹层。列表只返回摘要，查看具体申请时再取资料，轮询不能覆盖表单或重置焦点。切家、失权和退出时清空敏感状态。模拟版沿用独立人物和时钟，以同一验收样例校对两端行为。

## 6. 原有邀请流程的验证边界

以上设计取舍均已确定。独立测试云仍需验证账号并发、到期清理和跨端失权。真实微信私聊卡、真机及首次用户试用分别留证，模拟成功不计入真实验收。003 真实临时帮忙按其接入进度单独验收。

## 7. US5 家庭标识和孩子昵称

**决定**　家名和家庭头像由管理员在「我的家庭」维护。首页、切家、领取和保存复用同一份有权查看的家庭摘要。用姓名和头像帮助辨认，所有操作仍按家庭和孩子的原有标识定位。

**依据**　[家庭称呼](../../apps/miniprogram/src/services/roster.ts) 目前根据家庭顺序生成「我的家庭」「家人邀请的家庭 1」。[首页](../../apps/miniprogram/src/pages/home/index.tsx) 固定写「我家待办」，[任务标题](../../apps/miniprogram/src/components/time.ts) 对仅有一个孩子的家庭省略昵称。[云端任务](../../cloudfunctions/family/tasks/commands.ts) 与[模拟日程](../../apps/miniprogram/src/services/mock/schedule.ts) 已提供关联孩子的当前昵称，可直接用于展示。[聊天匹配](../../apps/miniprogram/src/services/chat/merge.ts) 需避免旧草稿里的昵称盖过最新名单。

**取舍**　家庭名可重名，成员自定义称呼也可变，均不能用作归属依据。逐场景生成文案，保留小橘子的品牌、助手身份和用户输入。向标题永久写入昵称会造成改名残留、重复显示和对外误传。单孩家庭仍可能有全家或家长自己的待办。

## 8. US5 邀请页可见范围

**决定**　外层微信卡片保留通用封面。打开有效邀请时可显示管理员逐次核对过的家名和孩子称呼短句。两项独立选择、默认关闭。加入前始终保留小橘子插画，家庭头像仅对已加入的家人展示。

**依据**　[收卡页](../../apps/miniprogram/src/pages/invite/index.tsx) 当前固定显示「一起照顾孩子」「小橘子家庭日程」。页面使用 [Sheet](../../apps/miniprogram/src/components/Sheet.tsx) 的 headline 和 note。指定卡和通用卡都有误转可能，持卡人打开页面时尚未获得家庭成员资格。

**取舍**　直接读取名单会让持卡人看到超出两行文案的资料。改用邀请生效时已核对的版本生成短句。未确认、资料变更或旧卡均能使用默认文案，接收人不会通过旧卡看到后来新增孩子的昵称。分享核对页明确说明误转风险。
