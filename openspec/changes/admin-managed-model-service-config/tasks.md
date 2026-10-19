> 管理状态（2026-10-13）：旧任务清单已停止，不得按本清单实施。用户最新要求按购买/开通套餐自动确定可选模型与额度，取消逐用户指定唯一默认的方向。所有任务保持未勾选；后续以经用户确认的套餐 OpenSpec 方案重新派工。

本清单描述原方案拟议的实施与验收工作，当前全部未勾选，仅保留历史参考。07仅完成规划，尚未 apply；真实调用、费用额度、部署和日常启用均不由本清单授权。

## 1. 确认实施边界与写入窗口

- [ ] 1.1 01整合 proposal/design/三个spec、08只读意见和BREAKING影响，取得用户对实施范围的确认；02仅在单独源码写入窗口使用 openspec-apply-change，所有角色完成或实质阻塞须主动回报当前01并释放窗口；验收为可追溯的确认与窗口记录，不把规划校验当作开工许可。
- [ ] 1.2 02在获批窗口复核实际分支/HEAD与design文件清单，提交最终完整路径及原配置/grant可恢复基线；验收为差异范围清单，无旧change、package/.env、无关源码或用户数据清理。

## 2. 建立明确的学生默认分配

- [ ] 2.1 在Grant v2兼容读取中增加可空 `default_llm_selection`，复用校验、锁和原子保存；验收覆盖旧单/多模型缺字段不自动写回、非法/未授权/owner-bound/secret引用拒绝及保存失败原数据不变。
- [ ] 2.2 在现有model access中解析学生有效默认与最小llm-options投影，保留管理员选择；验收覆盖两学生不同默认、缺失/删除/停用/撤权不fallback、owner-bound继续不可共享。

## 3. 补齐管理权限及安全读取

- [ ] 3.1 复用已有admin门禁，补齐settings草稿/个人Codex OAuth、实际 `api/routers/capabilities_settings.py` 与memory服务参数、legacy system tests；验收覆盖admin、普通/learner/custom/缺policy学生及auth关闭，拒绝时外部调用/job/磁盘修改为0，个人UI与回复语言仍可用。
- [ ] 3.2 将RAG各引擎配置GET/PUT、model-options/preflight、active-model/兼容性测试和外部连接收归管理，拆分KB学习字段与服务字段；验收为服务覆盖无副作用、授权命名/上传/查询/索引操作正常且embedding固定绑定不被改变。
- [ ] 3.3 收敛MCP配置/test/OAuth/catalog/install、CLI enabled配置及subagent detect/sync/connect/disconnect，保留授权工具使用和安全状态；验收为现有MCP/CLI/resource grants继续有效、未授权不能用、学生读取不触发个人连接。
- [ ] 3.4 为公共OAuth callback复用state校验并验证admin owner/有效期/一次性与取消状态；验收为合法管理员无cookie回调可完成，旧学生/错owner/缺owner/过期/重复state在token exchange和持久化前拒绝。

## 4. 固定所有执行入口的服务来源

- [ ] 4.1 在共享provider runtime与turn preparation/实际dispatch接入学生默认解析，忽略历史选择ID并拒绝受支持字段中的服务覆盖；验收覆盖HTTP/WS、新消息、历史续聊、导入、retry/regenerate、排队变更，纯事件replay不调用模型。
- [ ] 4.2 将CoWriter、memory runner、partner/backup及辅助task绑定接入同一受控来源和授权复核，核对design所列 `services/partners/runtime.py`、`api/routers/partners.py`、`services/partners/commands.py` 和 `services/memory/consolidator/modes/audit.py` 的实际派发；共享resolver已覆盖则只回归，验收为多入口均不能切换学生主模型或辅助服务，管理员现有选择与授权学习配置正常。
- [ ] 4.3 在Reason/Brainstorm等共用绑定/执行边界处理额外服务kwargs，内部读取scoped配置，不将密钥/URL注入工具参数；验收用哨兵值检查响应、SSE/WS、tool trace和错误/日志投影无泄露，query/context不受损。
- [ ] 4.4 停止学生legacy个人catalog/OAuth/MCP在加载、重载、自动刷新和重启中参与执行，补setup激活/inspect/credential引导的角色边界；验收为同ID个人配置不覆盖、个人provider/连接调用为0、旧文件摘要不变，主题/语言对话操作仍正常。

## 5. 复用原版桌面交互

- [ ] 5.1 在settings导航、extraPages、搜索/related入口、alias/深链接及store预加载统一门禁，角色变化清配置缓存；验收为学生无配置闪现/预载、旧地址显示原不可用状态、个人偏好可读写、管理员表单保留。
- [ ] 5.2 在GrantEditor原Models区加入有效授权项的默认单选并复用dirty/savebar/二次确认；验收覆盖取消默认授权需重分配或显式清空、失效项提示、资源加载失败禁保存、保存失败保留编辑，以及离页/切换学生/取消时继续编辑保留全部修改、确认放弃共同撤销。
- [ ] 5.3 移除学生在chat/CoWriter/memory/partner中的ModelSelector及setup/tour凭据和配置引导，拆分KB/MCP/CLI/连接智能体的管理控件与使用；验收为无新徽章/占位、授权学习仍可用、管理员原控件不受损。
- [ ] 5.4 沿现有组件和i18n完成缺默认/失效/服务失败/权限失效状态及必要契约同步；验收为禁发送保留草稿/附件、安全重试、默认中文与独立回复语言正常、生成契约检查及对应前端类型/测试通过。

## 6. 03独立验收与证据边界

- [ ] 6.1 03使用 openspec-verify-change 按design权限矩阵独立执行离线回归，检查拒绝前无副作用、两学生并发隔离、撤权后的下一调用、历史数据不变及秘值投影；验收期间冻结业务源码、03仅写验收产物，提交确切命令/结果和未覆盖项并回报01释放窗口，之后01才可再派02修复，不以02自测替代。
- [ ] 6.2 在获批窗口运行对应pytest、contracts:check、typecheck、相关node/unit、lint、i18n:check与build；验收为必要检查通过或明确记录环境阻塞，无真实provider请求或消费。
- [ ] 6.3 03用Chrome真实浏览器核查1024×768、1280×720、1440×900与light/dark/glass/snow，提交同条件前后截图及键盘/单选/错误alert/保存栏/深链接/账号切换证据；验收明确08只读复核与浏览器渲染的区别，真机和学生试用未验另列。

## 7. 交接、启用与版本窗口

- [ ] 7.1 管理员在启用前逐用户显式分配默认，01汇总未分配/失效清单、BREAKING影响、QA和回滚风险；验收为无隐式首项/全局active分配，无个人数据删除或索引自动重建。
- [ ] 7.2 01提交最终实现与独立QA供用户审阅；真实测试另给范围/请求次数/费用硬上限授权包，部署、日常启用分别按授权执行；04仅在获授权版本窗口整理OpenSpec/必要截图及既有CodeGraph状态，提交/推送仍须相应授权；验收为授权可追溯、角色回报01并释放窗口，未批准部分明确留待执行。
