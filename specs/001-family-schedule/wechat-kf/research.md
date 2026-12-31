# 微信客服接入依据

2026-12-29 核对。家长已在手机上验证直接发送和转发的文字、图片均能到达企微客户端。转发要多选一次「客服消息」，搜索无法直达。此次观察尚未覆盖 API。

- 选用[微信客服自建应用接口](https://developer.work.weixin.qq.com/document/path/94638)。指定客服账号交给 API 后原接待规则暂时失效，联调应隔离现有客服。保留手动录入，无需为此购买企微员工会话存档。
- [接收消息](https://developer.work.weixin.qq.com/document/path/94670)需要在回调后拉取正文。以文字和图片为限。[回复接口](https://developer.work.weixin.qq.com/document/path/94677)有接待状态和时效限制，用户发消息后的 48 小时内至多回复 5 条，用户继续发消息后可再次下发。只回应本次请求。关注发送失败事件。
- [企微帮助中心](https://open.work.weixin.qq.com/help2/pc/17961)说明未认证企业不可接待客户。客户端体验和正式 API 权限分别验证，先检查实际账号、认证要求和测试能力，暂不付费。
- [小程序接入](https://developer.work.weixin.qq.com/document/path/94739)需核实非个人小程序与同主体微信客服绑定。[服务条款](https://kf.weixin.qq.com/kf/eula)涉及咨询用途、隐私告知与授权。对外开放前向平台确认家长主动委托整理通知的适用范围，不将客服授权视为家庭数据授权。
