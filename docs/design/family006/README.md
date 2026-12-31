# 家庭身份、旧卡与页面补验

2026-12-31，微信开发者工具 CLI 与 miniprogram-automator。隔离模拟项目使用虚构家人和独立本机存储。卡片、头像和授权均未对外发送。首轮截图见[新手流程、审批及八种预览](../identity006/README.md)。

| 场景 | 实际操作和结果 |
|---|---|
| 首次与旧家 | [爸爸绑定](fatherBind.png) · [旧家庭补选入口](oldFamily.png) · [补选后](oldBound.png) |
| 直接进入 | [旧指定卡](oldTarget.png) · [加入](oldAccepted.png) · [原分工](oldHome.png) · [班级清单](directClass.png) · [微信 AI 重复事件](directAI006.png) · [活动](../activity004/README.md) · [帮忙](../help003/README.md) |
| 邀请异常 | [已取消](cancelEdge.png) · [附加参数](badEdge.png) · [申请跨天](appExpired.png) · [过期后重开](expiredReopen.png) |
| 申请 | [未填称呼](empty320.png) · [选择称呼](role320.png) · [自定义](input320.png) · [选图读取失败](noPhoto.png) · [无昵称](noNickSent.png) · [丢响应核对](submitted320.png) · [断网](networkOff.png) · [恢复](networkOn.png) · [撤回](customWithdraw.png) |
| 成员管理 | [本人昵称](D1self.png) · [管理员编辑](D1member.png) · [取消删除](D1cancel.png) · [确认删除](D1removed.png) · [本人原家庭](D1after.png) · [旧卡被拒](D1old.png) · [重入](D1rejoin.png) · [重入后旧卡](D1generation.png) |
| 编辑中失权 | [等待后输入仍在](focusStay.png) · [模拟成员关系失效后回本人家](lostAccess.png) |
| 家庭资料 | [裁剪本地虚构图片](avatarLocal.png) · [保存丢响应](profileLoss.png) · [恢复默认](profileDefault.png) · [同名两家](twinHomes.png) · [切换后](chosenTwin.png) |
| 孩子 | [未登记](D1after.png) · [单孩改名](oneChild.png) · [两孩](twoChildren.png) · [三孩](threeChildren.png) · [筛选面板](filterChild.png) · [只看小米](justChild.png) · [姓名展示确认](personalKids.png) · [开卡](kidsOpened.png) · [改名后文案回退](kidsObsolete.png) |
| 兼容 | [旧服务指定预览](compatPreview.png) · [生成](compatLink.png) · [取消](compatEnd.png) · [对外能力关闭保留自用](offChat.png) |
| 核对 | [主项铅笔与子项删除](newReview.png) · [删除建议](suggestionDelete.png) · [出行](reviewTravel.png) · [家庭页](familyLatest.png) |

### 尺寸与字号

模拟器窗口为 390px。仅在测试副本改变页面内容容器、对应媒体查询和字体设置，430px 内容按 90% 缩放，工具测得 387px。每种组合都实际打开、修改聊天标题、查看截图。活动页为取消后的旧邀请，名单保留取消前统计。此组画面不作为真机宽度、系统键盘、读屏或真实分享证据。

| 内容宽度 | 正文 px | 页面 |
|---|---|---|
| 320 | 17 | [首页](sizes/home320_17.png) · [待办](sizes/task320_17.png) · [家庭](sizes/fam320_17.png) · [聊天](sizes/editChat320_17.png) · [核对](sizes/review320_17.png) · [领取](sizes/list320_17.png) · [活动](sizes/act320_17.png) · [名单](sizes/guests320_17.png) |
| 320 | 21.5 | [首页](sizes/home320_26.png) · [待办](sizes/task320_26.png) · [家庭](sizes/fam320_26.png) · [聊天](sizes/editChat320_26.png) · [核对](sizes/review320_26.png) · [领取](sizes/list320_26.png) · [活动](sizes/act320_26.png) · [名单](sizes/guests320_26.png) |
| 375 | 17 | [首页](sizes/home375_17.png) · [待办](sizes/task375_17.png) · [家庭](sizes/fam375_17.png) · [聊天](sizes/editChat375_17.png) · [核对](sizes/review375_17.png) · [领取](sizes/list375_17.png) · [活动](sizes/act375_17.png) · [名单](sizes/guests375_17.png) |
| 375 | 21.5 | [首页](sizes/home375_26.png) · [待办](sizes/task375_26.png) · [家庭](sizes/fam375_26.png) · [聊天](sizes/editChat375_26.png) · [核对](sizes/review375_26.png) · [领取](sizes/list375_26.png) · [活动](sizes/act375_26.png) · [名单](sizes/guests375_26.png) |
| 430 | 17 | [首页](sizes/home430_17.png) · [待办](sizes/task430_17.png) · [家庭](sizes/fam430_17.png) · [聊天](sizes/editChat430_17.png) · [核对](sizes/review430_17.png) · [领取](sizes/list430_17.png) · [活动](sizes/act430_17.png) · [名单](sizes/guests430_17.png) |
| 430 | 21.5 | [首页](sizes/home430_26.png) · [待办](sizes/task430_26.png) · [家庭](sizes/fam430_26.png) · [聊天](sizes/editChat430_26.png) · [核对](sizes/review430_26.png) · [领取](sizes/list430_26.png) · [活动](sizes/act430_26.png) · [名单](sizes/guests430_26.png) |

工具给选图回调注入项目插画与读取失败的路径，删除确认框分别注入取消和确认，微信 AI 使用虚构接力事件。旧家庭由无首次字段的模拟存档启动，旧指定卡缺少个性化字段。另在临时副本令新版命令不可用，核对指定卡和手动添加。正式包无这些测试注入。
### 编辑与滚动

在 320px 放大字体内容区，注入 280px 键盘高度，聊天窗口从 844 缩至 564 再恢复 844。实际输入并发送 README 更正。此前收起键盘后「回到最新」会误挡住「查看改动」，复测底部距离为 0、2160.5、0px，浮层依次隐藏、出现、隐藏。

[输入](liftedOK.png) · [更正](correctingOK.png) · [07:50 结果](correctedOK.png) · [上翻](scrollManual.png) · [回到底部](scrollBack.png) · [选图退路](pasteFallback.png) · [取消语音入口](voiceBack.png)

[按下录音](voicePressed.png) → [上滑取消](voiceCancelled.png) → [保留文字](voiceText.png)。临时录音器仅计数，启动和停止各一次，转写请求为零，未录制音频。

### 长标题活动与连续打卡

虚构长标题和地点，使用上表相同的模拟设置。修复预览在年份中间折行和首页重复「集合」后重新打开页面。每组独立发布、填称呼、加一名孩子同行、确认参加、改为不参加。首页先后对两条待办触发 change，间隔 200 毫秒，再依次撤销。每组均从今天已完成回到还剩一件。仅在模拟项目内创建活动，未向微信联系人发卡。

| 内容宽度 | 正文 px | 页面 |
|---|---|---|
| 320 | 17 | [预览](sizes/longPreview320_17.png) · [滚动到底部](sizes/longAction320_17.png) · [报名](sizes/longReply320_17.png) · [2 人](sizes/longCount320_17.png) · [改答后 0 人](sizes/longChange320_17.png) · [连续打卡](sizes/rapidDone320_17.png) |
| 320 | 21.5 | [预览](sizes/longPreview320_26.png) · [滚动到底部](sizes/longAction320_26.png) · [报名](sizes/longReply320_26.png) · [2 人](sizes/longCount320_26.png) · [改答后 0 人](sizes/longChange320_26.png) · [连续打卡](sizes/rapidDone320_26.png) |
| 375 | 17 | [预览](sizes/longPreview375_17.png) · [滚动到底部](sizes/longAction375_17.png) · [报名](sizes/longReply375_17.png) · [2 人](sizes/longCount375_17.png) · [改答后 0 人](sizes/longChange375_17.png) · [连续打卡](sizes/rapidDone375_17.png) |
| 375 | 21.5 | [预览](sizes/longPreview375_26.png) · [滚动到底部](sizes/longAction375_26.png) · [报名](sizes/longReply375_26.png) · [2 人](sizes/longCount375_26.png) · [改答后 0 人](sizes/longChange375_26.png) · [连续打卡](sizes/rapidDone375_26.png) |
| 430 | 17 | [预览](sizes/longPreview430_17.png) · [滚动到底部](sizes/longAction430_17.png) · [报名](sizes/longReply430_17.png) · [2 人](sizes/longCount430_17.png) · [改答后 0 人](sizes/longChange430_17.png) · [连续打卡](sizes/rapidDone430_17.png) |
| 430 | 21.5 | [预览](sizes/longPreview430_26.png) · [滚动到底部](sizes/longAction430_26.png) · [报名](sizes/longReply430_26.png) · [2 人](sizes/longCount430_26.png) · [改答后 0 人](sizes/longChange430_26.png) · [连续打卡](sizes/rapidDone430_26.png) |


### 恢复

清理隔离存储后恢复原宽、字号和时钟，重开[模拟首页](restoredHome.png)。周二回执、周三东门集合与原分工仍在。仅查询本轮测试前缀，重开和等待后均为 0。已关闭隔离项目并清理临时副本。


## 2026-12-31 固定标题复测

本节替代前面截图中的旧动态大标题。微信开发者工具隔离模拟项目，资料均为虚构，未向微信联系人发送。

- [单孩首页](headings/home.png) · [全部孩子](headings/children.png) · [筛选大宝](headings/filtered.png) · [设置家名后](headings/namedHome.png)。大标题保持「我家待办」，筛选后剩余件数从 2 变成 1。
- [家庭名称](headings/familyName.png) · [指定邀请](headings/invitation.png) · [收卡](headings/join.png) · [通用邀请预览](headings/example.png) · [个性化收卡](headings/personalJoin.png)。收卡页将已授权的两行说明放在「加入家庭」下方。
- [核对](headings/review.png) · [分享预览](headings/preview.png) · [领取](headings/class.png) · [我的发布](headings/publications.png) · [分工记忆](headings/memory.png)。
- [发起活动](headings/event.png) · [报名中](headings/activity.png) · [我的活动](headings/mine.png)。

