# 002 · 研究记录与技术取舍

第 1–5 节为 2026-12-29 初选记录。第 6 轮已在独立测试环境部署三支 Nodejs20.19 云函数。第 7 轮以[实测记录](../001-family-schedule/quickstart.md)和下列复核为准。

## 1. 家庭记忆由谁保管

**选择**　使用 CloudBase 文档数据库保存家庭设定、短期分工证据及例外。建议由云函数按条件查找并解释。

**依据**　[腾讯 OpenAgentKernel](https://docs.cloudbase.net/ai/agent-development/frameworks/oak) 有会话持久化和用户长期记忆。
本项目要解决一家多账号、一个账号多家庭、同名成员、按孩子纠错、删除后不能回放。决定权必须能追溯到具体家庭的设置和人的操作。

**备选**　通用用户记忆适合个人对话，向量相似度适合找相近文字。接和送、不同孩子即使措辞相近也不能混用。
首版无需聊天存档、向量库、模型微调或独立 Agent 服务。未来加入自然语言设置时仍需家人核对后再写正式规则。

## 2. 模型边界与成本

**选择**　云函数通过 [CloudBase AI Node SDK](https://docs.cloudbase.net/ai/model/nodejs-access) 提取通知，
首选候选为 `hy4-flash`。[官方可用模型表](https://docs.cloudbase.net/ai/available-models) 列明其图片理解和结构化输出能力。
截图仅在当次请求通过[多模态输入](https://docs.cloudbase.net/ai/model/multimodal)使用，避免生成公开图片地址。

**依据**　“集合提前到 7:50”需要理解语义。“谁已确认、谁有权限”取决于实际记录。
模型只取本次通知，不能读家庭记忆、操作账号或启动分享。结构化输出仍做字段、时间、枚举校验。
目标环境用虚构通知核对模型开关、SDK 参数透传、延时及费用，未通过则保留文本编辑和手填。

**备选**　每次打开首页都调用模型会把网络延迟和费用带入打卡。一次整理默认只请求一次，默认不重试付费调用。
分工和“为什么”使用本家记录及固定文案，模型调用次数为零。

## 3. 身份与存储

**选择**　沿用 [Taro 云开发入口](https://docs.taro.zone/docs/apis/cloud/) 调普通云函数。
按[微信小程序调用云函数说明](https://docs.cloudbase.net/recipes/add-cloud-function-wechat-miniprogram) 从可信上下文取得 AppID、OpenID。
身份适配器须在目标运行时验证，缺少可信身份时拒绝家庭数据访问。禁止使用前端提交的用户编号兜底。

**依据**　[两种文档数据库能力差异](https://docs.cloudbase.net/database/capability-differences) 和
[PG Document 使用指南](https://docs.cloudbase.net/database/postgresql/pg-doc-usage) 显示部分环境没有文档级安全规则及传统 watch。
敏感集合统一设置客户端无权限，云函数每次校验角色和归属。首版前台页面按版本刷新，不依赖 watch。

**备选**　客户端直读和按单个创建者授权均无法表达同一家庭内不同角色的操作范围。

## 4. 并发、撤回和遗忘

**选择**　按[数据库事务约束](https://docs.cloudbase.net/database/transaction)使用服务端 Node SDK 短事务。
事务内仅按文档 ID 操作，不执行 where、网络模型调用或大批清理。文档给出的执行上限为 10 秒。
事务外按家庭版本读取候选，事务内复核版本并写同一家庭控制文档，避免只读校验与移除成员交错。

**依据**　读取快照本身不能排除并发更新。家庭内并发规模小，选择同一家庭写入串行化，减少错分配和记忆恢复。
普通打卡不产生分工证据。冲突只重算有限次数，用户手选优先。

**备选**　全量读取历史任务重新推断会使已清除的偏好复活。使用独立短期记录、删除代次及清理任务，避免重新挖掘旧任务。

## 5. 运行时与定时删除

**选择**　统一以 TypeScript 开发，按实际云环境选运行时。
[云函数 V2 说明](https://docs.cloudbase.net/cloud-function/v2) 列出 Node.js 24、Node SDK 4.x、环境 API Key 配置及定时触发器限制。
V2 用平台托管密钥，不在代码中保存。V1 可用[定时触发器](https://docs.cloudbase.net/cloud-function/timer-trigger)。
V2 选用独立的[腾讯云 SCF 定时任务](https://cloud.tencent.com/document/product/583/50723)执行相同清理逻辑，
以专用服务身份访问本项目环境，不开放客户端清理入口。部署前实测跨服务访问权限及成本。

**依据**　即使家庭不再打开小程序，过期证据和失败的截图清理仍须处理。读取时先过滤，到期即停用，物理删除单独重试。

**备选**　不假定新环境有 V1 定时器或自动过期索引，不用常驻服务器。选定实际环境后只启用一种调度方式。

## 初选时的验证条件

以上问题均有首选设计和失败处理。初始化独立测试环境后，用[验证指南](quickstart.md)核实身份、事务、模型、后台清理。
本轮没有部署云函数、开启计费或发送真实家庭数据。

## 6. 第 7 轮腾讯能力复核 · 2026-12-30

**选择**　继续使用 CloudBase AI 提取活动事实与场景线索，在家庭云函数里组合受限工具。天气首选腾讯位置服务 WebService。无需先购买 ADP 或新增聊天入口。以下是文档核对结果，尚未用本项目密钥调用天气。

| 能力与依据 | 可复用部分 | 本轮取舍 |
| --- | --- | --- |
| [CloudBase 模型表](https://docs.cloudbase.net/ai/available-models)和[Node SDK](https://docs.cloudbase.net/ai/model/nodejs-access) | 混元 hy4-flash 支持图片、结构化输出、工具调用 | 保留 orangeParse 逐请求 user 上下文、SDK 4.3.0、json_object 和严格校验。把多活动分组与场景线索合入一次解析。模型支持和本项目已验证的 SDK 参数分开看 |
| [CloudBase 工具调用](https://docs.cloudbase.net/ai/model/tool-calling)与[官方 OpenAgentKernel](https://docs.cloudbase.net/ai/agent-development/frameworks/oak) | 可注册工具，OAK 还提供 MCP、多轮会话、审批、长期记忆 | 当前输入是一次核对，日期、地区与查询条件可校验。由服务端按条件调工具，避免模型多轮费用、留存对话或绕过权限。以后出现跨轮追问再评估 OAK |
| [腾讯 ADP 工具节点](https://cloud.tencent.com/document/product/1759/112968)与[工具切换公告](https://cloud.tencent.com/announce/detail/2569) | 可编排 API 和异常分支。旧“天气”工具已于 2026-12-11 下线，替代项为腾讯位置服务 weather 和 WeatherAPI | 备选用于后续可视化编排。接入前逐项比对工具实际输出、脱敏、计费与延迟，不假定插件和直连字段相同。公告中的公测价格不能当作长期预算 |
| [ADP 记忆库](https://cloud.tencent.com/document/product/1759/138162) | 以记忆库和终端用户隔离，支持管理与删除。关闭记忆仍保留历史 | 一家多账号和跨家切换需要家庭、孩子、成员代次和撤回。保留自有授权及遗忘事务，不向记忆库同步家人或通知 |
| [腾讯位置服务说明](https://github.com/Tencent/tencentmap-webservice-skill/blob/main/SKILL.md)与[天气字段](https://github.com/Tencent/tencentmap-webservice-skill/blob/main/references/api-location-weather.md) | 市或区县行政区划代码、日预报、逐小时预报、生活指数 | 只查地区。按返回日期匹配穿衣和紫外线指数，缺失时仍能使用有依据的天气。路线规划需更多位置数据，首轮用已确认路程 |

**核验方式**　按[天气契约](contracts/preparation.md)在独立环境核对当前主体的 WebService 天气权限、调用额度、并发、出网、商用及展示与缓存许可。分别记录日预报、逐小时、生活指数的实际字段、时区与更新时间。授权不明时只跑离线样例，保留临行复查。不得把客户端 Key、个人定位或群通知送到测试工具。

**取舍依据**　一次普通整理至多一次推理。重开微信 AI 卡、从群领取、查看分工、打卡和复查均为零次推理。天气按有需要的地区及查询类型计次，记录成功率、超时率、调用量、用量账单及端到端耗时。对照同一批通知评估建议采纳、误报、重复与编辑次数，再决定是否值得引入工作流服务。
