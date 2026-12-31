# 微信客服第一版接入计划

2026-12-29 · Spec Kit 标识 wechat-kf · [目标](spec.md) · [核实依据](research.md) · [验收步骤](quickstart.md)

## 第一阶段只验证自动收发

用独立测试客服、自建应用和 CloudBase 测试环境验证「转发 → 程序收到 → 原会话固定回执」。先检查 API 菜单、接管范围、认证状态和测试环境网络要求。保留原接待配置记录，切换前核对影响范围。如仅支持接管现有业务账号，先停在本地模拟。

拟在 cloudfunctions/wechat-kf 中隔离 HTTPS 回调、消息拉取和发送。回调快速应答，正文处理不阻塞回调。以 TypeScript 和 Vitest 做本地回放。测试文字仅回复「小橘子收到测试文字啦」，图片回复「小橘子收到测试图片啦」。此阶段不下载图片原件，不调用模型，不读写家庭数据。

## 第二阶段接回现有核对页

在 apps/miniprogram/src/pages/notice 增加可选入口，沿用 Taro、React 与现有字体、导航和布局。完成身份连接后，经服务层复用 [notice.parse、source.save 和 checklist.claim](../contracts/family.md) 及 pages/review。引入真实解析、临时文件清理和家庭保存时依赖 001 的云端工作，见[开发顺序](../../implementation-order.md)。先用固定样例验证卡片能打开本人的草稿，再验证 CloudBase AI。自动回复使用通用标题，不展示家庭或孩子信息。

## 项目约束复核

设计前后均按[项目宪法](../../../.specify/memory/constitution.md)检查。仅主动提交、仅本人核对、云端鉴权、手动确认、原图用后清理。保持首页一个整理入口，维持模拟、测试与正式环境隔离。新增边界见[数据模型](data-model.md)和[接口约定](contracts/kf.md)。这是 001 的增补计划，不改变原 124 项任务状态。
