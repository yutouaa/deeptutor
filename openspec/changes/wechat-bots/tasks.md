# 任务

## 1. iLink 客户端与回答整理

- [x] 1.1 `services/wechat/ilink.py`：扫码登录（含验证码、换主机、已绑定）、长轮询、发文字、输入状态、上线下线通知、图片密钥与解密、主机和地址白名单
- [x] 1.2 `services/wechat/formatting.py`：去 Markdown、LaTeX 转 Unicode、切段与截断
- [x] 1.3 `tests/services/wechat/fake_ilink.py` 假 iLink 服务（比真服务更严：context_token、回复次数上限、-14）
- [x] 1.4 测试：协议形状、状态解释、失效处理、安全检查、整理与切段
- [x] 1.5 `THIRD_PARTY_NOTICES.md` 写明 dsh-im 与 openclaw-weixin 的出处和许可证

## 2. 绑定记录、接口与网页

- [x] 2.1 `multi_user/wechat_bindings.py`：机器人与绑定关系、主人、状态、同意时间；0600 文件，原子写
- [x] 2.2 `api/routers/wechat.py`：学生开始绑定、查询、解绑；管理员总开关和总览；路由锁定测试更新
- [x] 2.3 学生账号页的绑定卡片（`features/wechat/StudentWechatCard.tsx`）；管理员页 `/admin/wechat`（总开关、机器人一览、解绑）；各语言文案

## 3. 网关与学生机器人

- [x] 3.1 网关（`services/wechat/gateway.py`）：每个机器人一个轮询任务，-14 标记「需重新扫码」，退避与放弃，随领导进程启停
- [x] 3.2 微信消息到学生回合的桥（`services/wechat/student_bot.py`、`app/wechat_turns.py`）：文字、图片、语音转写、命令 /新对话 /额度 /帮助、去重、排队、额度提示、回复预算
- [x] 3.3 测试：端到端（假 iLink → 网关 → 假回合 → 回复），以及真的 `TurnApplicationService` 加脚本化假引擎

## 4. 收尾

- [x] 4.1 删除学生时清理微信数据（`purge.py` 与对应测试）、审计事件、管理员页网关状态
- [x] 4.2 部署手册第 12 节、`CLAUDE.md` 一句话、CI 跑微信测试；真机测试清单见下面第 6 节

## 5. 家长机器人

- [x] 5.1 绑定与同意流程、解绑（`services/wechat/parent_bot.py`）
- [x] 5.2 用量汇报（`reports.py`，数据只来自 `PlanStore.turn_history`）、每周日晚上 8 点推送（尽力而为）；**话题摘要不做**（隐私）
- [x] 5.3 学生页「家长能看到什么」和每位家长「最近一次消息」
- [x] 5.4 未成年人监护人确认（网页勾选，或家长机器人已回复同意）

## 6. 真机（yu）

微信那一侧云端和测试环境碰不到，下面这些只能在真手机上做。用备用微信号比较稳妥（学生一个、家长一个，各一部能扫码的手机；
同一部手机扫自己的码时，先截屏，再在微信里「扫一扫」从相册选）。

- [ ] 6.1 扫码、验证码、被拒绝的各种情况：同一个微信连两次、家长和学生用同一个微信、二维码过期、输错 4 位数字 5 次
- [ ] 6.2 量出三个常量并改掉：`ilink.py` 的 `MAX_REPLIES_PER_INBOUND`（每条入站消息最多能回几条）、
  `formatting.py` 的 `MAX_SEGMENT_CHARS`（每条最多多少字）、`context_token` 能用多久（决定周报推不推得出去）
- [ ] 6.3 学生：文字题、拍照作业题、语音、会写得很长的回答（看分段）、公式的显示；/新对话 /额度 /帮助；
  连发两条消息；回答过程中看到「正在输入」
- [ ] 6.4 家长：先发一句话、看自我介绍、回复「同意」；对照网页管理后台核对报告里的数字；「帮助」「关闭周报」「取消连接」；
  周日晚上 8 点后有没有收到周报
- [ ] 6.5 对着微信 ClawBot 连接页上的条款，核对 `openspec/changes/wechat-bots/proposal.md` 里写的几条是否一致
- [ ] 6.6 隐私政策、监护人确认的说法、「我是 AI」要不要每条回答都标：见 PR 说明里的问题
