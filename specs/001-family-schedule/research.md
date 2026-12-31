# 001 · 家庭日程技术选型

2026-12-29 核对。首版遵循[项目宪法](../../.specify/memory/constitution.md)与[设计规范](../../DESIGN.md)。
本次依据 Taro 和腾讯云公开资料设计，微信开发者站未能直接读取。实际 AppID 能力需在独立测试环境验证。

## 一、先跑通页面，再切换真实数据

**决定**　Taro 4.x、React、TypeScript，复用 Taro 基础控件。页面调用同一套服务接口，
开发构建先注入虚构家庭和可控时钟，随后切换云函数。生产构建排除模拟数据及身份切换工具。

**依据**　[Picker](https://docs.taro.zone/docs/components/forms/picker) 与 [Button](https://docs.taro.zone/docs/components/forms/button)
可以覆盖分工、时间和主动分享。封装纸边页头、任务行、公共事项行及行内反馈，便于保持设计一致。

**备选**　先引入完整 UI 库或直接把云调用写在页面里都会扩大 Mock 与真机之间的差异。首版不新增 UI 库。

## 二、家庭访问与多人编辑

**决定**　微信小程序通过 Taro 云服务层调用已绑定本 AppID 的独立环境。
[微信小程序云函数上下文](https://docs.cloudbase.net/recipes/add-cloud-function-wechat-miniprogram)用于识别调用者。
敏感集合禁止客户端直读写，云函数查有效成员和资源归属。按任务写最终状态，按家庭版本在前台刷新。

**依据**　[数据库能力差异](https://docs.cloudbase.net/database/capability-differences)显示部分环境不支持传统 watch 和文档级安全规则。
[服务端事务](https://docs.cloudbase.net/database/transaction)要求事务内只按文档 ID 操作，限时 10 秒。
限定短事务，共享 002 的家庭版本文档，避免两个领取者都新建副本。

**备选**　仅靠按钮防重不能解决两台手机同时领取。仅按任务标题去重会合并不同孩子的同名事项。

## 三、公开清单与家庭副本

**决定**　同一来源可有多个不可变公开版本。分享路径只携带随机引用，家庭领取始终按来源去重。
分享和领取独立。核对、预览和领取使用同一公共事项组件，公开输出只允许确认后的班级字段。

**依据**　[Taro 页面转发](https://docs.taro.zone/docs/react-page)描述了点击行为和自定义内容。
显式传标题、完整落地路径与安全封面。只记录点击尝试与接收方实际打开，不将前者算作送达。

**备选**　分享家庭对象可能泄露分工，直接发布同一份可编辑数据会改变旧卡片。两者均不采用。

## 四、提醒与后台清理

**手机日历**　由负责人在任务详情主动添加，单次用 [wx.addPhoneCalendar](https://developers.weixin.qq.com/miniprogram/dev/api/device/calendar/wx.addPhoneCalendar.html)，
重复用 [wx.addPhoneRepeatCalendar](https://developers.weixin.qq.com/miniprogram/dev/api/device/calendar/wx.addPhoneRepeatCalendar.html)。
默认单次，每天、每周或每月重复均须本人选择。写入前预览标题、起始时间、重复范围和提前量，避免带入孩子姓名、原通知、截图或家庭分工。
写入期间防止重复点击，再次添加时提示可能重复。系统通知权限和日历设置决定最终提醒效果。
任务变动后提示用户自行修改或删除旧事件。日历授权被拒、用户取消或设备不支持时保留待办，不自动订阅微信。

**微信单次提醒**　作为补充，预先加载可用模板，点击时调用
[Taro.requestSubscribeMessage](https://docs.taro.zone/docs/apis/open-api/subscribe-message/requestSubscribeMessage)。
依据[腾讯云订阅说明](https://cloud.tencent.com/document/product/1301/103770)，一次性模板按一次许可一次发送设计。
先验证项目类目、模板字段和服务端发送凭据。微信侧授权和服务端成功登记都满足才显示开启。

**依据**　[CloudBase 发送示例](https://docs.cloudbase.net/recipes/add-subscribe-message-cloud-function)限定了适用环境，
本项目使用微信小程序云调用链路，不直接套用另一登录体系的示例。发送适配器以该 AppID 的服务端订阅消息能力为准。
若模板或通道不可用，直说未开启，保留小程序内待办。禁止替他人授权或承诺必达。

**备选**　不依赖手机后台倒计时。依据[云函数版本差异](https://docs.cloudbase.net/cloud-function/v2)，
沿用 [002 运行时决策](../002-family-agent/research.md)，V1 用定时触发器，V2 使用独立 SCF 定时作业。
每分钟扫描到期记录，最终发送前重查权限和任务。通知与图片清理共用调度入口，各自隔离失败。

## 五、Agent 与通知

**决定**　沿用 [002 的模型研究](../002-family-agent/research.md)。解析只输出可编辑事实。
原文仅供本次编辑，必要的已核对内容形成私人来源清单。模型失败照常手填。

**依据与备选**　识别和分工分开后，领取、勾选、改派无需再调模型。避免用通知原文充当家庭记忆。
用虚构春游样例核对结构、纠错、耗时、费用、原图清理和失败补偿，不预设云端实测结论。

## 六、微信 AI 的页面接力

**决定**　按[微信接入方式第 3.4 节](https://developers.weixin.qq.com/miniprogram/dev/ai/integration.html)
使用独立分包、按需注入、固定接力页和 `wx.onAgentHandoff`。页面实例 ID 用于分发，
同一卡片的草稿引用用于重试，两者用途不同。仅传结构化候选项，不申请用户原文透传。
依据[能力介绍](https://developers.weixin.qq.com/miniprogram/dev/ai/guide.html)，
沿用小程序登录身份，云函数仍逐次检查本家成员资格。

**依据**　独立演示 `build/notice-ai-preview` 的四个字符串能表示家长会，无法可靠区分集合和回执期限。
主项目 [Notice](../../packages/contracts/src/notice.ts) 已支持多行、冲突候选和缺项标记。
采用明确的对象数组，按需添加独立的相对日期提示。原子接口先校验，主包再验证，云端不信任客户端事实之外的指令。
直接展示已有结构化结果，避免重传原图和重复调用 CloudBase AI。

**备选与风险**　共享单个“最新草稿”会串页，URL 带正文会扩大暴露范围。改用页面实例一次性传值。
Taro 接力时序、卡片重开是否保留引用、微信 AI 实际选中技能及完整对话能否稳定返回，均需[分层验证](quickstart.md#微信-ai-接力验收)。
演示接口直调只证明样例能生成，不能证明真机点卡成功。若重开不返回原引用，提示回首页核对已有待办，不自动重建。
从应用内上传截图时仍执行 FR-008。微信 AI 入口不索取图片文件，不承诺清理平台侧聊天记录。

## 七、家庭订阅与用量

**决定**　遵循宪法 V。首版按免费流程验证复用意愿，仅记录未来设计。后续家庭内共享订阅和额度，
付款账号用于管理自己的购买记录。成员身份、付费资格和本人提醒授权分别校验。
账号跨家时按选定家庭查权益，防止付费资格随人转移。

**依据**　[微信 AI 接口支持表](https://developers.weixin.qq.com/miniprogram/dev/ai/reference/api.html)
列明原子接口不能调用 `wx.requestPayment` 或 `wx.requestVirtualPayment`。
[微信虚拟支付说明](https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/business-capabilities/virtual-payment.html)
要求小程序内数字付费功能走虚拟支付。商业化前核实所选商品、家庭共享规则、主体与各端订阅资格，
由购买者在小程序内确认。月付或年付与自动续费签约分开评估。本方案没有假定已获自动续费权限。

**备选**　按个人计费会让两名家长重复购买。按卡片点击计量会把预览和重试算入用量。
拟按本家成功调用自有模型的业务请求统计，免费额度由未来产品策略设置。
微信 AI 侧费率没有作为成本假设，运营时按实际云账单核对，避免把权益次数和云厂商计费混为一谈。
