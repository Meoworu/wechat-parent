# Implementation Plan: 活动邀请与多人协作

**Branch**　`004-activity-invitation`（Spec Kit 标识，工作区无 Git 分支） · **Date**　2026-12-30 · **Spec**　[spec.md](spec.md)

## Summary

在 [005 小橘整理](../005-chat-to-cards/plan.md) 的同一入口中提供两条可独立验证的路径。

- **老师发布任务**　核对公开清单后即可分享。家长按家庭首次成功领取，老师只看该版首领称呼和状态。老师更正后，家长对照新旧内容，点「更新我家」才改原待办，保留分工、打卡和私人安排。
- **朋友相约活动**　「叫上朋友一起」先保存或复用组织安排，再由本人预览、发布、转发。每个微信账号可独立回复，参加后可选个人或家庭日程。发起人分别看到有效报名份数、人数、已加入的接收家庭数。改期后重新确认报名和更新家庭日程分开进行。

005 负责对话、卡片、行动入口和查询展示。004 负责活动服务、收卡与结果页、领取反馈。001 的分享和家庭副本、002 的变更核对、003 的交接失效各扩展一次。首页继续优先待办，只保留「小橘创建」。

## Technical Context

| 维度 | 决策 |
| --- | --- |
| 语言与平台 | TypeScript 5.9、Taro 4.3.3、React 18.3.1、微信小程序。本地 Node.js 24、pnpm 10.34.10，云函数 Nodejs20.19 |
| 依赖 | Valibot 1.2 严格契约、wx-server-sdk 5.0.1-beta.2、esbuild、Vitest 4。解析与降级复用 005 和现有 orangeParse，业务查询不调模型 |
| 存储 | 独立 CloudBase PG Document 的 orange_schedule。云端维护来源、快照、家庭副本、回复、关联和最小反馈。本机仅暂存同行选择、核对和当前有权投影 |
| 工程 | 现有 monorepo 的小程序、共享契约、家庭云函数和维护函数。复用命令总线与 mock/cloud 适配。无独立后台或新付费服务 |
| 测试 | 先做权限、唯一性、未知结果和旧卡回归，再按契约联调。Vitest、隔离云并发、微信开发者工具、iOS 与 Android 真机、多账号和首次用户试用分开记录 |
| 性能 | 正常网络 20 次跨账号更新至少 19 次在 5 秒内反映。发起人详情前台约 2 秒串行刷新，名单分页 20 条。家庭函数 15 秒预算，云事务控制在 10 秒以内，外部调用在事务外 |
| 范围 | 6 个故事、22 条功能要求、7 组成功标准。一次性活动，上海时区，到集合时间截止。面向班级和朋友群，不做群点名、审批、收费、签到、广场或自动通知 |
| 约束 | 无需建家庭档案才能报名。家庭操作按当前成员代次核验。确认前不得发布、回复、接手或订阅。持卡可转发，禁止据此访问名单或家庭。提醒与旧日历分别处理 |

## Constitution Check

按[项目宪法 2.0.0](../../.specify/memory/constitution.md) 检查。结果仅代表设计符合约束，运行时证据按[验证指南](quickstart.md)补齐。

| 原则 | Phase 0 研究前准入 | Phase 1 设计后复核 |
| --- | --- | --- |
| I 主动分享 | 草稿可核对，按用途另行确认 | 通过，活动和任务分别预览、激活、主动转发，模型无执行权 |
| II 独立副本 | 同家同来源唯一，手改与打卡保留 | 通过，首次领取与采用版本分离，目标安排唯一，更新必须本人核对 |
| III 云端验权 | 组织、回复、成员、临时帮忙分权 | 通过，身份来自调用环境，逐次验证主体、用途、版本、归属和代次 |
| IV 数据最少 | 仅显式反馈，禁止同行和日志泄露 | 通过，名单仅特定本人可查，旧卡无追补，公开字段白名单，短期记录到期清理 |
| V 独立闭环 | 可手填、独自保存、直接领任务 | 通过，发布无需领任务，活动无需补家庭资料，春游与旧入口独立验证 |
| VI 待办优先 | 单入口、直达卡片、操作有反馈 | 通过，复用左右按钮、单按钮满宽、异常恢复，六种宽度字号组合验收 |
| VII 核实习惯 | 报名、同行和临时帮忙不形成分工习惯 | 通过，家庭建议隔离，仅一级分工，接送仍需人工确认，失败保留手动操作 |

两次设计检查通过，无需宪法例外。

## Project Structure

### Documentation (this feature)

| 产物 | 用途 |
| --- | --- |
| [research.md](research.md) | 六组技术决策、代码依据、平台限制与备选比较 |
| [data-model.md](data-model.md) | 记录、状态、唯一键、索引、事务和清理 |
| [contracts/activity.md](contracts/activity.md) | 发布、回复、汇总、日程、变更与提醒 |
| [contracts/checklist.md](contracts/checklist.md) | 领取告知、首领反馈和跨版本更正 |
| [contracts/cases.json](contracts/cases.json) | 三组活动统计序列与春游三家版本样例 |
| [quickstart.md](quickstart.md) | 环境、运行命令、逐步预期及量化验收 |

### Source Code (repository root)

下表为后续实施位置，保留原有路由和分包。

| 路径 | 复用及新增职责 |
| --- | --- |
| apps/miniprogram/src/app.config.ts、pages/notice、pages/class、pages/preview | 005 聊天卡消费动作。班级页增加告知、新旧对照、更新。共用公开预览，保留 pages/review 的微信 AI 接力 |
| apps/miniprogram/src/pages/activity、pages/publications、components | 拟新增活动详情、我的活动及个人日程、我发布的任务、名单与差异组件。从「小橘整理」菜单回看。按 [DESIGN](../../DESIGN.md) 保持暖色、时间与文字状态，双按钮左右排列 |
| apps/miniprogram/src/services | 扩展 cloud、模拟适配、claim、share、calendar、collaboration。新增活动状态恢复和前台刷新，原卡和独立页面读同一结果 |
| packages/contracts/src | 新增 invitation 与反馈、版本核对 schema。扩展 lists、preparation、task、reminder、commands。保留 activity.ts 的时间分组语义和 publicList 投影 |
| cloudfunctions/family/core、activity | 扩展事务、索引查询、回执和命令注册。新增活动模块处理组织、回复、资格、日程、统计和变更，严禁客户端直读 |
| cloudfunctions/family/sources、copies、agent | 同版激活、首领计数、映射和更正。复用家庭规则，禁止从报名或同行学习 |
| cloudfunctions/family/tasks、invites、reminders、handoff、cloudfunctions/maintenance | 联动列表、成员失权、旧授权关闭、发送前检查和短期记录回收 |
| tests/activity-invitation、tests/integration、vitest.config.mts、scripts/check-weapp.mjs | 将回归文件加入实际测试收集，检查新路由、模拟隔离、旧卡与独立技能入口 |

**Structure Decision**　同一服务维护活动事实和授权。面向个人的读写与现有家庭写分开验权，涉及同一动作时共用数据库事务。公开任务快照保留当时版本，活动引用始终指向当前状态。

## Phase 0 研究结论

[调研](research.md) 已确定身份、转发、事务、统计、首次领取、变更与失效策略。以活动行串行裁决报名，接收家庭各自确认更新。对话不持有业务名单。真实微信授权、服务端事务竞争和多端刷新属于联调验证项。

## Phase 1 交付顺序与需求覆盖

沿用[开发顺序](../implementation-order.md)，先完成 005 文字卡、自用及稳定行键。活动和清单分别按同一动作契约联验。具体拆分见[任务清单](tasks.md)。

| 顺序 | 故事和要求 | 设计检查点 |
| --- | --- | --- |
| 先接任务 | US5、6 · FR-015、FR-016、FR-021、FR-022 | 同版激活、跨家领取、首领反馈与旧卡保护。更正共用 002 的 changePreview / confirmChange，先实现映射和失效处理 |
| 发起邀请 | US1 · FR-001、FR-002、FR-003、FR-004、FR-017 | 005 自用 ready 后再发布，跨群同一活动，取消转发可回看 |
| 回复与变更 | US2、3 · FR-005、FR-006、FR-007、FR-008、FR-009、FR-010、FR-011、FR-018 | 本人回复唯一、名称与人数分离、变更重新确认、截止与未知结果 |
| 加入日程与反馈 | US4 · FR-012、FR-013、FR-014、FR-019、FR-020 | 加入独立提交、失权立即生效、提醒两次校验、原卡和详情统计一致 |

**启用与回退**　先上线兼容旧卡的服务读取和版本保护，再在独立测试环境分别验证反馈、变更和活动写入。未具备 002 安全变更或 003 交接失效时，保留可用路径并明确提示受影响操作暂不可用。出现问题先停新入口和新增发布，保留已发卡读取、退出、取消、失效校验、记录和状态核对。不可把新卡降为旧式无告知领取，也不能回滚到忽略活动状态的提醒发送逻辑。未完成真机、跨账号和用户验收前不计为已交付功能。
