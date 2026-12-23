# 任务

## 1. 中转站计量器

- [x] 1.1 `deeptutor/services/llm/metrics.py`：`relay_chat_v1` 的绑定校验、端点校验、请求体校验、预占上界
- [x] 1.2 中转站用量解析 `_relay_usage`，流式只在收尾块结算
- [x] 1.3 结算时不比对响应模型名；超出声明窗口只停用该绑定
- [x] 1.4 `deeptutor/services/plans/store.py`：保存套餐时写入带绑定后缀的计量器 id
- [x] 1.5 测试：`tests/services/llm/test_metrics.py` 的中转站用例
- [x] 1.6 `scripts/relay_smoke.py`：真实价目、套餐、账本、provider 代码经中转站全链路实测（公司网关 46 个模型已跑）
- [ ] 1.7 在后台界面走一遍：建模型配置 → 录价 → 加进套餐 → 学生实际对话扣点

## 2. 计费规则

- [x] 2.1 对方返回 HTTP 4xx/5xx 时释放预占（`PlanStore.release_rejected`）；连接失败、超时、流式中断仍挂起
- [ ] 2.2 思维链已含在 `completion_tokens` 里且总数自洽时按输出价结算（待确认）
- [x] 2.3 408、499、504、524 不算明确拒绝，预占仍挂起
- [x] 2.4 上游无视关闭思考时停用该绑定（`thinking_not_disabled`），流式与非流式一致
- [x] 2.5 给被停用的绑定加恢复入口（现在只能新建模型条目）——已在 admin-ops-console 第 2 节实现

## 3. 自动路由

- [x] 3.1 `deeptutor/services/llm/routing.py`：成组、失败分类、冷却与熔断、候选顺序
- [x] 3.2 `plan_physical_call` 里按候选逐家尝试；provider 路径和 agentic 客户端路径都经过这里
- [x] 3.3 学生模型列表按路由组合并（`multi_user/model_access.py`）
- [x] 3.4 测试：`tests/services/plans/test_routing.py`
- [x] 3.5 经公司网关实测：错误密钥、模型已下线、绑定被停用三种情况都自动换到下一家并正常结算
- [x] 3.5a 校验已保存的模型选择时看路由组全部成员；换家用的客户端按事件循环隔离
- [x] 3.6 后台界面：模型编辑页的“自动路由”区（路由组、权重、策略、会话固定），`web/components/settings/ModelsWorkspace.tsx`
- [x] 3.7 从 CodexPlusPlus 移植轮换、权重、额度优先、速度优先、手动、会话固定（AGPL-3.0，见 proposal 的许可证说明）
- [x] 3.8 经公司网关实测轮换、会话固定、速度优先；余额接口按真实返回核对过
- [ ] 3.9 健康、速度、会话固定等状态跨 worker 共享（放进 `runtime/coordination`）
- [ ] 3.10 会话固定改用真正的会话 id（要先把会话 id 带进计费身份）
- [ ] 3.11 路由状态页：各成员的健康、平均耗时、余额
- [x] 3.13 接了请求不出字也换家，首字时限随这一家平时的快慢放宽；第一个字之前断线同样换家
- [x] 3.14 学生聊天、解题、出题的请求补上绑定 id，自动路由在真正的提问里生效
- [x] 3.15 换家后被放弃的那次不收学生的点数，占用当场还；真实花费记进后台用量（`PlanStore.waive_attempt`）
- [ ] 3.12 正式商用前处理 `routing.py` 的 AGPL 许可（开放源码或重写）
