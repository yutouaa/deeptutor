> 管理状态（2026-10-13）：本方案已被用户新的套餐决定替代，未获实施批准，不得 apply 或据此派工。学生的可选模型与额度必须由购买/开通的套餐权益决定；不再采用管理员逐用户指定唯一默认模型或隐藏全部模型切换的方案。以下保留为历史规划参考，其中管理员独占平台服务配置与凭据的边界仍适用。新的套餐规划由07准备，付款范围与额度计量方式待用户确定。

## Why

学生应直接开始学习，模型和外部服务由唯一管理员统一配置。当前多个配置接口已有管理员限制，但个人 OAuth、MCP、部分知识库服务参数、工具调用参数和多处模型切换仍可绕开这一产品边界；需要同时收敛界面、接口和实际执行来源。

## What Changes

- 所有 `role=user` 使用管理员为该用户显式分配的默认模型，覆盖普通、learner、custom 及没有 learning policy 的用户；管理员保留现有配置和模型选择能力。认证关闭时沿用现有本机管理员行为。
- 在现有 Grant v2 增加 `default_llm_selection={profile_id, model_id}`，与模型授权同次原子保存；默认只能来自有效、可共享的已授权模型。保留授权列表，不创建套餐或新的角色。
- **BREAKING**：学生不再切换模型、配置个人外部服务或进行连接测试/OAuth；历史个人配置保留但不参与受控服务执行。旧授权未显式分配默认时停止新的模型调用，提示联系管理员，不自动选首项或退回个人订阅模型。
- 管理员统一管理 LLM、任务模型、embedding、搜索、语音、图像/视频、解析、RAG 引擎、MCP、CLI 和连接智能体的服务配置。复用已有配置存储及权限判断，补齐读取、修改、删除、测试、OAuth、安装和运行时入口。
- 保留学生主题、界面语言、独立的模型回复语言及个人学习偏好；保留现有授权下的资料上传、知识库查询、学习工具和连接服务使用。学习数据操作与平台服务参数严格区分。
- 使用原版设置导航、配置表单、GrantEditor、保存栏和错误状态；移除学生侧各处 ModelSelector 及配置引导，处理权限等待、默认缺失/失效、保存失败和服务暂不可用状态。
- 建立离线权限矩阵与桌面浏览器验收目标，明确08只读方案复核、03独立QA和真实服务验证的证据边界。

## Capabilities

### New Capabilities

- `admin-managed-service-configuration`：管理员统一管理平台服务，学生只能获得最小可用信息和授权使用能力；覆盖 HTTP、对话工具、OAuth 和运行时加载。
- `student-assigned-default-model`：显式的每用户默认模型、授权一致性、请求及重试中的服务端解析、旧配置兼容和失败退路。
- `managed-config-desktop-ui`：复用原版桌面设置与授权编辑器，按角色展示配置，消除学生切换和配置引导，并定义可访问状态与视觉验收。

### Modified Capabilities

无。当前 `openspec list --specs` 返回空；已有 `auth-admin-shell-management-ui` 是未归档 change，本方案继承其唯一管理员和桌面边界，不改写其产物，也不恢复已删除的旧 UI/Phase3 文档。

## Impact

- 后端：现有 auth/learning access、Grant v2、model access/provider runtime、turn preparation/execution、CoWriter、memory、partner、知识库、settings/system/capabilities、MCP/CLI/subagent 和 setup/工具绑定入口。
- 前端：settings 导航/路由/store、模型配置工作区、GrantEditor、聊天/CoWriter/memory/partner 选择入口、知识库创建/引擎配置、MCP/连接智能体及 setup/onboarding 引导；必要的共享类型与生成契约同步。
- 数据：只增加默认引用并停止读取学生服务配置，不删除用户目录、令牌、会话、资料、旧授权或既有索引；不进行批量重建。
- 无新增依赖、付费体系、价格/订单/支付/计费、App/小程序、Phase3 学习扩建或全面 Usage/路由改造。
- 本轮仅写本 change 的规划，任务全部未勾选；需01整合并提交用户审阅，规划通过不构成实现、真实调用、消费、部署、日常启用或 Git 操作授权。
