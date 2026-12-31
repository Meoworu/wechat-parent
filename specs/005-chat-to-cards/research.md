# 005 技术调研与决策

核对日期为 2026-12-30。依据包括仓库源码、项目锁定的类型声明、腾讯与微信官方资料。第 1–6 节记录设计期取舍和成本估算。第 7–8 节记录本次技术验证和测试云联调，未开通新服务。

## 1. 卡片如何理解一轮对话

**决策**　在现有 `orangeParse` 增加独立的 `chat.interpret`，复用混元、日期和事实校验，按本轮片段提取意图、事实及改动。客户端用确定性规则合并。模型只见本次主动提交的片段与参考日，引用对象、孩子、私有备注和旧卡均由本地解析。像“周日”“改到十点”这类表达返回待定位的变更。卡片标题、动作、下一步和进度由受校验事实及有权读取的业务结果组成。

**依据**　现有 [parse-notice](../../cloudfunctions/parse-notice/notice.ts) 的 `runActivities` 要求整行只分给一组，`linesFor` 不能保证拆开逗号相连的购物与徒步。现有 `validate` 以整组 `photo` 开关决定是否核对文字日期、时间和地点，不能让一张图给所有文字提供证据。新契约改用片段与字符范围，对明确引用、相对时间和日期单独处理。原 `notice.parseActivities` 保持兼容。使用 [CloudBase 模型能力表](https://docs.cloudbase.net/ai/available-models) 已列出的图片与结构化输出能力，沿用 [现有生成配置](../../cloudfunctions/parse-notice/index.ts) 的非思考模式和 JSON 输出，服务端继续严格验型。

**备选**　关键词分发无法处理同一活动的不同意图。托管长对话或自由调用工具会扩大历史留存和写权限。首版只做有限意图与白名单查询，保留手填。询问进度时走当前授权的业务查询，不能把查询结果再交给模型概括。

## 2. 图片来源、包体和识别

**决策**　复用 [NoticeInput](../../apps/miniprogram/src/components/NoticeInput.tsx) 的相册入口、[压缩与读取](../../apps/miniprogram/src/services/notice.ts)、[临时登记](../../cloudfunctions/maintenance/uploads.ts)。使用 `chooseMedia` 的 image、album，多选后按原顺序每图一次，`image_url` 使用内存 data URL。主动粘贴只接收宿主明确交付的本地位图或临时路径。首版保守关闭未验证的位图入口，保留文字粘贴和相册，设备实测后按平台启用。

**依据**　[微信官方类型](https://github.com/wechat-miniprogram/api-typings/blob/master/types/wx/lib.wx.api.d.ts#L5775-L5779) 及项目 Taro 4.3.3 的 `types/api/device/clipboard.d.ts` 给出的剪贴板数据是字符串。本次无法直接读取微信开发文档站，未获得能跨 iOS、Android 返回位图的保证。模拟器粘贴文字、H5 粘贴文件和相册选图不能作为真机粘图通过的证据。不能轮询剪贴板、解析其中的地址或取远程图片。

[多模态输入](https://docs.cloudbase.net/ai/model/multimodal)支持图片。现有每图 Base64 上限 790000 字符，服务端检查 JPEG/PNG 和规范编码。另受[云函数请求体限制](https://docs.cloudbase.net/error-code/EXCEED_MAX_PAYLOAD_SIZE)影响，文档区分文本 100 KB 与其他 6 MB，不能推断本项目调用一定走大包通道。先用 90000 字节作为单次完整 UTF-8 请求的保守应用预算，按独立环境实测调整，保持单图原上限。超预算先降质，仍不清晰就提示裁剪重选或手填，不自动分割后重复计费。多张图绝不直接拼成一个大请求。

**备选**　引入 OCR 会多一道识别与计量，且不能取代场景理解。持久文件链接增加泄露面。首版不新增 OCR 或云端文件存储。临时登记只保留身份、状态和到期时间。

## 3. 短语音与授权

**决策**　选择微信录音管理器加腾讯云 [SentenceRecognition](https://cloud.tencent.com/document/product/1093/35646) 短句识别，由 `orangeParse` 的独立 `chat.transcribe` 服务端适配器内存转交。优先现有受限运行角色及临时凭据，若无法安全授权则关闭语音，不在客户端放密钥。服务端官方 SDK 的 ASR 模块仅在实现此通道时加入函数构建依赖，并关闭自动重试。业务侧保留键盘文字和系统输入法。

**依据**　[微信录音类型](https://github.com/wechat-miniprogram/api-typings/blob/master/types/wx/lib.wx.api.d.ts#L10519-L10582) 和本项目 `types/api/media/recorder.d.ts` 支持 MP3。先取 16 kHz、单声道、32 kbps、每段 15 秒，约 60000 字节，Base64 约 80000 字符，按实际长度复核。超出时提示分段重录。接口取 SourceType=1、VoiceFormat=mp3、EngSerViceType=16k_zh、DataLen 为编码前字节数。供应商限制 60 秒、Base64 后 3 MB，产品取更小预算以适配小程序。供应商只收到语音，无家庭或卡片信息。

录音由用户主动触发，先核对隐私授权、scope.record 及系统麦克风，松开可取消，确认发送才上传。切家、中断和页面销毁时停止并废弃过期回调。原声不入云存储。按[腾讯语音 FAQ](https://cloud.tencent.com/document/product/1093/35802)，原音频与识别文本的保存政策不同，文档提及结果文本可能保留 7 天，未区分全部接口。上线前需确认短句接口适用范围、数据处理与用户告知。这条要求同样适用于确认混元服务侧留存和调用日志。未通过时不开真实用户通道。项目只承诺自身不存转写，不声称供应商或系统缓存零留存。

**备选**　持续监听、实时流式转写与本轮一次性输入不匹配。微信侧语音插件还需另核能力、授权和用量，本期不并接。录音不可用时由用户主动改用输入法或文字。

## 4. 单次成本怎么算

**决策**　区分模型 Token、语音成功识别次数、云函数与数据库用量。示例仅用于比较路径，不等于 CloudBase 环境的实际账单。

- [CloudBase 可用模型](https://docs.cloudbase.net/ai/available-models)要求以当前环境控制台为准。[成长计划](https://docs.cloudbase.net/ai/ai-inspire-plan)与 [AI 计费说明](https://docs.cloudbase.net/ai/FAQ)显示符合条件的模型可抵扣，额度用完后可能继续消耗套餐资源点。不能把已接入模型视为无限免费。
- 缺本环境单价时仅借用[腾讯 TokenHub 的 hy4-flash 刊例](https://cloud.tencent.com/document/product/1823/133811)作敏感性估算。假定无缓存、每百万输入 0.5 元、输出 2 元，单次参考值 = (输入 × 0.5 + 输出 × 2) / 1000000。输入包含系统提示和视觉 Token。不可从图片字节数推算实际 Token。
- [腾讯 ASR 计费](https://cloud.tencent.com/document/product/1093/35686)列出开通后一句话识别每月 5000 次免费额度，优先抵扣免费和已购包，再按账户后付费状态处理。假设进入日结首档，3.20 元/千次即约 0.0032 元/次。6000 次成功、当月免费额度完整且没有预付包时，若允许付费且在首档，超出部分示例为 3.20 元。此处仅说明风险。

| 虚构场景 | 成功识别与调用 | 假设用量（输入 / 输出） | 模型参考价 | 加上 ASR 首档后的参考合计 |
| --- | --- | --- | ---: | ---: |
| 一段文字 | 1 次混元 | 1200 / 300 | 0.0012 元 | 0.0012 元 |
| 一张截图 | 1 次混元 | 3000 / 500 | 0.0025 元 | 0.0025 元 |
| 一段语音创建 | 1 次 ASR，转写后 1 次混元 | 1200 / 300 | 0.0012 元 | 0.0044 元 |
| 两图后语音改时间，再打字补私有备注 | 2 次图片理解、1 次 ASR、2 次语义理解 | 2 × (3000 / 500) + 2 × (1000 / 100) | 0.0064 元 | 0.0096 元 |
| 重开、展开、查报名、打卡、重新分享、旧 AI 接力 | 0 次 ASR 和混元 | 0 / 0 | 0 元 | 0 元 |

**依据与控制**　同一消息的文字和语音转写合并为一次语义分析，图片单独处理，结果本地归并。上述混合行的两次语义输入是先后发送。免费抵扣时 ASR 增量可为零。实际核算需按模型 usage、ASR 成功计数、函数资源占用与数据库读写对账。无 usage 时记未知，不记零。

**备选**　不接受默认重试、自动换付费供应商或默认消耗新套餐。独立测试前核对服务是否已开、共享账号其他用量、余额、后付费和超限策略。新增能力按环境及用户预留次数，费用无法约束时关闭相应新增通道。请求结果未知时不释放该份预算，不自动重试。

## 5. 恢复、权限和多步操作

**决策**　会话与输入保留在内存。30 天内仅在本机分身份存最小草稿、动作引用和恢复进度。云端复用 [家庭事务](../../cloudfunctions/family/core/cloudbase.ts)、[来源绑定](../../cloudfunctions/family/sources/commands.ts)、[分批领取](../../cloudfunctions/family/copies/materialize.ts)。每步有独立操作号，每个业务对象有独立唯一约束。业务成功与微信面板状态分开。

**依据**　`ctx.write` 事务复查当前家庭与代次，回执只有 24 小时。`operation.status` 只适合任务。现有 `parse` 记录只防重，不支持结果回放。故业务写靠持久对象查询恢复，识别丢包走手动恢复，禁止在云端缓存聊天。按[事务限制](https://docs.cloudbase.net/database/transaction)采用短事务、按键读写，所有模型和网络请求在事务外。在项目 PG Document 适配器另测锁后重读、超时与冲突，不能只凭文档声称通过。

**备选**　纯本地状态无法反映其他账号的回复。把保存、微信转发、报名放入同一事务会混淆可恢复步骤，且无法证明送达。使用原卡主动刷新和有权业务查询。

## 6. 同一来源的更正和 004 衔接

**决策**　班级卡继续展示发出时的快照。首次领取与已应用版本分别存放，后续由接收家庭按明示差异更新。活动邀请则指向可变活动，报名确认版本与家庭采用版本分开。临时协助依赖 003 的资格和失效规则。

**依据**　[公共投影](../../packages/contracts/src/public-list.ts) 移除 itemId，外部副本可能使用 row-i，ready 时删除分组。须在服务端保留不公开的稳定行映射。校服或水壶自身有 doneVersion，核对不增加父任务版本。单靠标题、位置或 task.version 无法安全更新。[002 变更契约](../002-family-agent/contracts/preparation.md)已定义变更预览及确认，代码只接入首次建议等命令。复用该契约扩展，按 7C 的落地进度共享实现。[小程序云适配](../../apps/miniprogram/src/services/cloud.ts) 仍拒绝 help.*，家庭云路由也未注册真实交接。

**备选**　重领一整份会破坏打卡，静默推送会越过家长选择。旧副本不猜对应关系，提供明确对齐或手工修改。004 独立负责活动及反馈业务，005 定义调用与展示要求，不能用聊天记录拼名单。

## 7. 文字聊天组件实测（2026-12-30）

在临时项目用 Node 24.14、Taro 4.3.3、React 18.3.1、TSX 和微信开发者工具验证。下列大小为本地文件字节，非上传压缩包。三套均为 MIT，未在项目安装。

- [TDesign 微信小程序](https://github.com/Tencent/tdesign-miniprogram) 1.18.1（包内更新日志 12 月 10 日）。页面 usingComponents 指向相对路径，直接处理原生 WXML 时 Taro 将动态图片 {{avatar}} 当文件读，报 ENOENT。临时用同名空组件生成模板，再拷贝 esbuild 打包的原生脚本、样式、WXS 与递归依赖。chat-list 用空 data、reverse=false，内放 chat-message 和 chat-sender。普通 View 的 slot 属性未显示卡片，改 Taro Slot name=content 后，模拟器截图显示右侧消息、左侧按钮和输入栏，点击计数从 0 到 1。列表和气泡连同 Markdown 等依赖 503758 字节，加输入后 67 个文件 551157 字节（逐组件打包存在重复，并非理论最小值）。列表内置滚底、反序和虚拟列表，data 模式固定渲染，不能直接按行插卡。输入支持多行、键盘跟随、附件及语音扩展。加载、思考和增量内容可展示，主题可改，精确跳到旧行仍要对接内部滚动区。未实测其媒体、长文键盘及流式性能。
- [CloudBase 组件](https://docs.cloudbase.net/ai/agent-ui/agent-ui-mp) 与[源码](https://github.com/TencentCloudBase/cloudbase-agent-ui)。实际提取 components 约 656 KiB（磁盘占用），打包入口，在模拟 wx 和 Component 下注册，属性为 bot/model 配置等，组件内管理滚动、发送、语音、文件、流式消息，customCard 走工具结果。接现有云函数需改发送、历史及卡片实现。未调用其模型。
- [CloudBase 小程序 SDK](https://docs.cloudbase.net/ai/agent-ui/agent-ui-mp-sdk) beta 标签实装 0.0.14，CJS 52069 字节。在 Node 直接加载缺 Behavior，注入测试 Behavior 后 rebuildUiMessages 将用户消息转为 parts。提供 AG-UI 传输、流式状态和工具事件，无气泡或输入 UI，现有 Result 契约需额外转换。两种 CloudBase 方案只验证加载及接口，未验证微信渲染，未独立确认最新维护频率。
- 采用 Taro ScrollView、Textarea、React 自有消息布局，复用日程业务组件。避免主包引入上述依赖和二次构建，不改独立微信 AI 分包。原生图片选取、预览与录音留待媒体阶段。一次只展示通过校验的候选，处理中提供文字反馈，不把流式 JSON 或模型思考作为消息。

## 8. 独立测试云验证

2026-12-30 通过微信开发者工具调用现有 hy4-flash。模型只接收参考日与本轮短编号片段。SDK 的 user 需要微信事件上下文，移除 input 后传入以维持鉴权。模型可按段给唯一连续原句，服务端还原 UTF-16 范围并核对日期、时刻、地点与字段白名单。家庭服务另做准备建议。参见[实测](quickstart.md)和[插槽截图](../../docs/design/chat005/probe.png)。

测试云使用原套餐。小橘文字识别的日窗按上海时间切换，默认每环境 20 次、个人 8 次，仅限新 chat.interpret。用 ORANGE_CHAT_TOTAL、ORANGE_CHAT_PERSONAL 调节，ORANGE_CHAT=off 可关闭新识别。失败和结果未知计入尝试，不自动补调。次数保护不能推导实际 token 账单。真实盲测前另核对预算，本轮未做供应商留存验收。
