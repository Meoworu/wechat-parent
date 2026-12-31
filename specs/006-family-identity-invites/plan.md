# Implementation Plan · 家庭身份与成员邀请优化

**Branch**　`006-family-identity-invites`（Spec Kit 识别名，当前工作区无 Git 分支）  
**Date**　2026-12-30　**Spec**　[006 需求](spec.md)　**优先级**　P1

## Summary

保留「添加家人」用于线下分工。在现有「我的家庭」和微信家庭邀请页完成身份设置和邀请。首页、日程及选择家庭的入口同步展示家庭资料。

| 场景 | 关键决定 | 生效点 |
| --- | --- | --- |
| 我是爸爸 | 新管理员首次进入「我的家庭」用可跳过的选择面板标明本人。已有称呼复用，新增称呼与本人绑定一次提交 | 本人确认后保留原身份和分工 |
| 我想邀请已有的妈妈 | 使用现有指定邀请和原家人记录。外层卡片不显示家庭身份，打开后核对称呼、权限和可选资料 | 妈妈主动确认后加入，无须第二次审批 |
| 名单里没有爷爷 | 管理员分享通用卡，爷爷自行填写。申请资料与正式名单分开，同名由管理员选择关联或区分新称呼 | 管理员同意后取得家庭成员资格，申请人主动进入时才切家 |
| 我想认出是哪一家、哪位孩子 | 管理员可设置家名和头像，家内按当前关联显示昵称。发卡前独立预览家名与孩子称呼 | 成员查看本家资料。加入前只有打开有效邀请才可看到经确认的两行文字 |

两条邀请路径共用成员加入规则。单卡一人，24 小时内完成接受或审批。拒绝、撤回、取消和到期均不能新增成员。现有成员删除、失权和提醒清理继续沿用原流程。

## Technical Context

| 项目 | 本轮方案 |
| --- | --- |
| 语言与环境 | TypeScript 5.9、React 18.3.1、Taro 4.3.3，微信小程序。沿用项目 Node.js 24 本地工具、Nodejs20.19 云函数目标和 pnpm 10.34.10 |
| 依赖 | 复用 @orange/contracts、Valibot 1.2.0、现有微信分享按钮、SelectionSheet、AvatarEditor、wx-server-sdk 与 esbuild。无新增框架或付费资源 |
| 存储 | 既有 CloudBase PG Document 的 orange_schedule。扩展家庭索引、本人提示状态，新增独立通用邀请记录。模拟版继续使用独立 Store 和虚构身份 |
| 测试 | Vitest 4、模拟与本地云处理器共用场景、微信开发者工具、独立测试云多账号、两端真机和首次用户试用。见[验证指南](quickstart.md) |
| 项目类型与规模 | 现有小程序、共享契约、orangeFamily、orangeMaintenance。5 个故事、19 条功能要求、27 个情景、8 项成功标准。复用现有家庭、邀请、首页、待办和清单等页面，不新增管理后台 |
| 体验与可靠性 | 4/5 首次用户 30 秒内完成身份选择。4/5 家庭独立完成两路邀请。审批列表沿用家庭页可见时约 3 秒刷新节奏，不后台轮询。5 类并发与重试各 5 轮，重复入家、错误绑定和越权均为零 |
| 限制 | 一户一位管理员，一个账号在同一家最多一个身份。仅管理员管理邀请。家庭外不展示原名单或已存照片。无自动发卡、催办、管理员转让、群发、AI 代批或新增通知授权 |

## Constitution Check

依据[项目宪法 2.0.0](../../.specify/memory/constitution.md)。两次检查的对象为设计，运行结果另验。

| 原则 | Phase 0 前检查 | Phase 1 后复核 |
| --- | --- | --- |
| I 主动分享 | 管理员核对后主动微信分享，收卡人明确确认 | 通过。两类微信卡分开处理，接受、申请、审批与临时接手互不代替 |
| II 家庭独立 | 原家庭的数据和当前选择独立 | 通过。入家只追加资格，复用已有家人 ID，原清单不迁移 |
| III 可信身份 | 管理员、申请人与收件人的权限分别核实 | 通过。家庭锁内重读，原卡按本人、称呼和成员代次核对，旧版不能批准通用申请 |
| IV 最少收集 | 不要求真实姓名、手机或微信资料 | 通过。外层卡片不含家庭身份。有效邀请内页仅按本次授权显示文字，家庭照片限成员。终态按用途清理 |
| V 单人闭环 | 邀请与设置身份可跳过 | 通过。单人录入、分工、领取、打卡和原入口独立可用 |
| VI 操作从简 | 首页待办优先，窄屏和大字可操作 | 通过。身份面板限家庭页，取消不丢输入。沿用图标、选择弹层和原生分享 |
| VII 分工记忆 | 身份和称呼不得推导习惯 | 通过。申请不进名单，绑定不触发自动改派，删除沿用清理流程，接送仍需本人确认 |

无须豁免。分享卡没有核实具体收件人身份的能力，指定邀请存在误转风险。发卡前提醒私发给本人，误发可取消，已误领可删除。通用申请明确交由管理员核对。

## Project Structure

### Documentation (this feature)

| 产物 | 用途 |
| --- | --- |
| [spec.md](spec.md) | 目标、角色和验收范围 |
| [research.md](research.md) | Phase 0 既有实现、取舍与待实测边界 |
| [data-model.md](data-model.md) | Phase 1 家庭资格、状态、事务与清理 |
| [contracts/commands.md](contracts/commands.md) | 命令、授权、返回范围、兼容与恢复 |
| [contracts/interface.md](contracts/interface.md) | 页面、卡片、交互和隐私边界 |
| [quickstart.md](quickstart.md) | 测试准备、分层验证与成功标准 |
| [tasks.md](tasks.md) | 按用户故事拆分的执行清单与依赖 |

### Source Code (repository root)

以下为计划触及的目录，括号内为拟新增的文件。本轮仅产出设计文档。

```text
packages/contracts/src/
  invite.ts  roster.ts  membership.ts  avatar.ts  commands.ts  index.ts
cloudfunctions/family/
  index.ts  core/{cloudbase,sdk}.ts  tasks/commands.ts  sources/commands.ts
  invites/commands.ts  (invites/general.ts)  (invites/join.ts)
  roster/commands.ts  (roster/identity.ts)
cloudfunctions/maintenance/
  index.ts  retire.ts  (invitations.ts)
apps/miniprogram/src/
  pages/family/{index,invitation,AvatarEditor}.tsx  (IdentitySheet.tsx)  (InviteReview.tsx)
  pages/invite/index.tsx  pages/invite/route.ts  pages/home/{index.tsx,child-filter.tsx}
  pages/task/index.tsx  pages/class/view.tsx  pages/review/index.tsx  pages/notice/index.tsx
  components/{Sheet,TaskRow,ChatCard,HomePlans,Preparation}.tsx  components/time.ts
  services/{roster,session}.ts  services/chat/merge.ts
  components/SelectionSheet.tsx
  services/{cloud,write,collaboration,share,avatar-photo}.ts
  services/mock/{schedule,store,runtime,roster,collaboration,index}.ts
tests/
  family-schedule/{roster,avatar,collaboration,invite-page,reminders}.test.ts
  integration/{family-access,schedule-cloud}.test.ts  integration/schedule-fixture.ts
```

**Structure Decision**　按现有职责扩展。共享层定义严格命令、校验和投影。家庭服务负责授权、状态转换与回执，维护作业只负责清理。客户端负责展示与用户确认，模拟版复用契约和相同验收数据。无需修改解析云函数、聊天识别或活动报名。

## Phase 0 · 调研结论

现有指定邀请要求目标家人已经存在，旧 accept 还要求填写显示名。通用申请不能占用这个入口。采用独立通用记录和新版开卡投影，指定邀请存储和原链接保持可用。既有事务和回执可复用，需补齐跨家庭写同一账号的保护，详见[调研记录](research.md)。已明确各设计决策，云端竞态和微信跨端行为留给实施验收。

### US5 展示规则与隐私边界

- **家庭资料**　管理员在原家庭页维护家名、预设头像或照片。复用头像重绘和默认图案，头像与个人资料分开。按本人有效成员关系生成家庭摘要，供切家、首页和保存目标使用。资料更新局部刷新，不重建会话或清空聊天草稿。
- **孩子昵称**　任务用实际 childId 取当前名单，不再因 singleChild 省略已关联孩子。首页筛选的可见条件独立保留。聊天草稿中旧昵称不能覆盖当前名单。无关联事项不自动认领，已编辑标题不回写。
- **邀请展示**　两类邀请均在签发前核对收卡页两行文案，家名和孩子昵称分别确认，版本变化后按项回退。保留原路由和通用封面。版式与多孩示例见[页面契约](contracts/interface.md)。
- **对外边界**　核对云端 sources/commands.ts、模拟版 privateNames 以及切家 publicDraft 的私有信息过滤。家庭名、家人昵称、孩子昵称与头像不得自动加入公共内容。用户原文含隐私时沿用原有核对，不静默改写。旧资料撤权后清空摘要，切家晚到响应丢弃。

## Phase 1 · 集成顺序与验收

| 交付范围 | 实施要点 | 先验证的行为 |
| --- | --- | --- |
| 契约与旧数据 | 新增命令同步登记云端与模拟校验表。旧家庭缺标记按已跳过，原邀请按指定处理。建立共享场景和可控时钟 | 旧版指定邀请读写正常，旧客户端不能直接接受通用卡。额外字段和跨用途引用被拒 |
| US1 本人身份 | 从新家庭初始化到设置、跳过和原子新增绑定。受控 SelectionSheet 沿用关闭动效与原有调用方式 | 跳过、重入、同名、已有绑定、连续点击、跨家旧响应。见 A1、A2 |
| US2 指定邀请 | 提取共用入家事务，保留原有微信按钮、路由及本人重开。补可选昵称与头像，指定对象固定 | 重试、误转、取消分享、原分工、旧链接和卡面隐私。见 B1、B2 |
| US3 通用申请 | 新增创建、申请、撤回、管理、同意和拒绝。审批按新建或关联二选一，终态和定时清理一起交付 | 误收无权、审批前隔离、同名关联、到期竞争与清理失败。见 C1–C3、D2 |
| US4 成员与恢复 | 复用本人资料、管理员改名、删除和当前权限校验。将切家、失权和回执恢复贯穿前述路径 | 旧卡重开、跨账号、两个家庭同时加入、删除后重入、春游与接送回归。见 D1、D3、SC-003 至 SC-006 |
| US5 家庭个性化与孩子昵称 | 与 US2、US3 同步定义可选邀请文案，独立验证家名头像、家庭摘要和任务标题。旧资料缺字段使用默认 | 两类邀请四种组合、同名切家、单孩不漏名、多孩不猜人、改名和失权。见 E1–E4、SC-007、SC-008 |

### 联调与回退

- 先用虚构家庭跑契约、模拟与处理器回归。测试云具备专用身份和清理条件后，先核对服务端、维护作业与老卡，再打开新版测试入口。未授权不发真实邀请，不操作生产。
- 资料或预览能力缺失时恢复默认称呼和插画，禁止把姓名拼进分享路径。新版命令不可用时隐藏新建通用邀请，保留原有线下添加和兼容的指定流程。收卡端查不到状态时保留重试，不改走另一种接受方式。
- 回退时先停止新建通用邀请，保留既发卡的查询、审批、撤回、取消与清理。确认没有待处理资料后再停用相关入口。已经加入的成员继续走原家庭关系，禁止靠回滚名单恢复旧权限。

## Complexity Tracking

宪法检查无例外。新增通用邀请文档用于隔离未批准资料，新增账号写锁用于避免跨家庭整份覆盖。二者均在现有存储及服务范围内，不引入第二套家庭名单。
