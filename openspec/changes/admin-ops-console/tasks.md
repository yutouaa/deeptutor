# 任务

## 1. 待核对清单

- [x] 1.1 `PlanStore` 新增列出挂起尝试的读取方法；`GET /api/plans/admin/pending`（require_admin），返回学生、用户名、profile/model、计量器、原因、预占点数、创建时间、operation_id
- [x] 1.2 `PlanStore` 新增人工处理：单条尝试，动作只有“按预占上限扣”“全部退回”，必填原因；复用现有的扣点与释放逻辑，处理周额度、加油包、到期归属与自动结算一致；幂等；写 `reconciliation_audit`
- [x] 1.3 `POST /api/plans/admin/pending/{attempt_id}/resolve`（require_admin）；契约走 `deeptutor/api/contracts/` 并重新生成前端契约
- [x] 1.4 后台“待核对”标签页：列表、按回执核对（现有 reconcile 接口）、人工处理弹窗（动作 + 原因）
- [x] 1.5 测试：列表只含挂起项；两种人工处理后余额、周额度、加油包正确；重复提交幂等；非管理员 403；审计记录存在

## 2. 停用计量器恢复

- [x] 2.1 列出与恢复 `disabled_meters` 的方法和接口（require_admin），恢复必填原因并留审计
- [x] 2.2 后台“停用的计量器”标签页
- [x] 2.3 测试：恢复后学生重新看得到该模型；非管理员 403
- [x] 2.4 完成后勾掉 `relay-metering-and-routing/tasks.md` 的 2.5

## 3. 用量与费用看板

- [x] 3.1 `GET /api/plans/admin/usage`：参数为起止时间、分组（学生 / 模型 / 中转站）；从 `attempts` 汇总调用次数、结算、释放、挂起、消耗点数、折合成本（元，按尝试冻结的费率和换算；拿不到换算时只给点数，不能当 0）
- [x] 3.2 `GET /api/plans/admin/usage/attempts`：逐次明细，按时间倒序分页，可按学生、模型、状态筛选
- [x] 3.3 后台“用量与费用”标签页：统计卡、分组表、明细表；不加图表依赖
- [x] 3.4 测试：汇总数字与账本一致；未知成本不显示为 0；时间筛选边界

## 4. 中转站状态

- [x] 4.1 管理员接口读出 `routing._STATE` 里各绑定的余额比例、熔断/冷却到期时间、平均耗时（只读）
- [x] 4.2 在“用量与费用”页显示；注明“重启后清空，仅单进程准确”

## 5. 回归遗留

- [x] 5.1 阅读测验帮助对学生隐藏入口；后端仍保持 403
- [x] 5.2 `PlanMeteredStream`：取消后后台读完用量时确实关闭 SDK 响应；对齐 `tests/services/llm/test_openai_stream_cleanup.py`、`test_agentic_chat_wire_messages.py` 的冲突断言
- [x] 5.3 Anthropic 流式路径收到 HTTP 错误时释放预占，与 OpenAI 路径一致
- [x] 5.4 HTTP 400 只在错误文本表明这一家没有该模型或线路（已下架、无可用渠道、价格/倍率未配置、model not found 等）时换下一家；其余 400 视为请求本身有问题，不换家

## 6. 收尾

- [x] 6.1 文案补 zh、en、de、pl（hu、it 缺键是另一件事，不在本批）
- [x] 6.2 回归：按 CLAUDE.md 的方式对比改动前后失败集合，前端 `npm run check:fast`
- [x] 6.3 更新 `openspec/launch-plan.md` 的已知代价一节

## 7. 学生体验页

- [x] 7.1 `PlanStore.turn_log`、`services/student_experience.py`、`GET /api/plans/admin/experience?days=`（只有管理员）
- [x] 7.2 后台页 `/admin/experience`（`web/features/admin-experience/`），侧栏多一项；文案只补 en（源串）和 zh
- [x] 7.3 测试：`tests/services/plans/test_student_experience.py`、`web/tests/admin-experience-page.spec.tsx`；用真后端的数据在电脑和手机尺寸上看过

## 8. 数据总览页

- [x] 8.1 `PlanStore.call_log`、`last_asked`，`services/admin_data.py`，`GET /api/plans/admin/data?days=`、`/admin/data/students/{account_id}`（只有管理员）
- [x] 8.2 后台页 `/admin/data` 和 `/admin/data/<账号id>`（`web/features/admin-data/`），侧栏多一项；总览、学生体验、用户三页的学生名字链过去；文案只补 en（源串）和 zh
- [x] 8.3 `GET /api/plans/admin/data/export`（`services/admin_data_export.py`），五张表
- [x] 8.4 「用量与费用」页加输入、输出 Token，模型和中转站写名字
- [x] 8.5 测试：`tests/services/plans/test_admin_data.py`、`tests/api/test_plans.py`、`web/tests/admin-data-pages.spec.tsx`、`web/e2e/student/admin.e2e.ts`；用 1,600 多次假提问在手机、平板、电脑尺寸上看过
- [ ] 8.6 收入和毛利：等 yu 定收款怎么记账
