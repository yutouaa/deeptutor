## Context

动机见 proposal.md。只读基线为 `develop` / `e2857e486ac1982ccd77537bbe14d7c275607053`；本轮实际写入只在本 change。当前没有 `.codegraph/`，按 AGENTS 跳过 CodeGraph。`openspec list --specs` 为空，已完整读取同仓 `auth-admin-shell-management-ui` proposal/design/spec；本方案沿用唯一管理员与桌面边界，旧 UI/Phase3 待选稿及已删除交接不作为恢复依据。

当前代码已复用的防线及缺口如下。行号是本基线的定位证据，实施前按实际版本复核；这是源码观察，不是漏洞利用验证。

| 位置 | 当前行为与方案影响 |
| --- | --- |
| `deeptutor/api/main.py:601`、`deeptutor/api/routers/auth.py:704`、`deeptutor/multi_user/learning_access.py:34` | 通用 `_auth` 使用 learning surface，普通/缺省 policy 用户不能因此视为管理员；配置边界需显式角色校验，与学习授权并行 |
| `deeptutor/api/routers/settings.py:908`、`:1041`、`:1707`、`:1941` | 根 GET 已给学生返回 UI；catalog/apply/test-provider 等多数已有 admin 校验，保持并补漏，不重做存储 |
| `deeptutor/api/routers/settings.py:573`、`deeptutor/api/routers/auth.py:745` | 个人 Codex OAuth 开放；公共 callback 依赖 state，不能简单加登录 cookie 要求 |
| `deeptutor/multi_user/grants.py:79`、`:161`、`model_access.py:196` | Grant v2 有授权列表、无默认字段；当前允许选择任一授权模型 |
| `deeptutor/multi_user/personal_models.py:128`、`deeptutor/services/config/provider_runtime.py:852` | 用户个人 profile 可合并并覆盖同 ID，需停止学生运行时加载，不删除数据 |
| `deeptutor/services/session/turns/request_preparer.py:503` | 请求/会话选择及首个可用模型回退；历史快照、排队与重试都需重新解析 |
| `deeptutor/api/routers/knowledge.py:1444`、`:1497`、`:1550`、`:1620`、`:1660`、`:1806`、`:1988` | 多引擎共享配置/active-model 尚有缺口；LightRAG 部分 PUT 已 admin，不能只封其写入口而遗漏 GET/探测 |
| `deeptutor/api/routers/space_mcp.py:93`、`:139`、`:170`、`:256`、`deeptutor/services/mcp/manager.py:296` | 学生个人配置、授权、测试及 loader 均存在；GET 可触发连接，需权限先于副作用 |
| `deeptutor/api/routers/space_cli_apps.py:88`、`:136`、`subagents.py:57`、`:117` | CLI 安装已有 admin，学生 enabled 配置需收回；subagent 发现/同步/连接/移除要区分使用 |
| `deeptutor/capabilities/setup/access.py:75`、`apply.py:158`、`tools.py:66`、`:213` | 全局写入和配置作业已有 `can_write`；inspect 仍返回全局内容，credential 引导仍可给学生，补读/激活/引导，不重写写入机制 |
| `deeptutor/tools/builtin/__init__.py:59`、`:616`、`deeptutor/runtime/registry/tool_registry.py` | Reason/Brainstorm wrapper 可透传额外服务 kwargs；工具 schema 不是执行权限边界 |
| `web/features/settings/store/SettingsStore.tsx:760`、`web/features/settings/navigation/settings-pages.ts:122` | store 先加载 settings/draft；附加页面、深链接及账号切换缓存也需门禁，不能只隐藏菜单 |

01汇总了后端只读审查；08已完成实际 Hallmark 只读 UI 方案复核并释放窗口，本稿合入其状态、GrantEditor 和布局建议。**只读方案复核不等于渲染验收**；没有新截图、线上请求、真机或学生试用结论。

## Goals / Non-Goals

**Goals:** 最小改动补齐服务配置边界，复用 require_admin/can_write、现有 catalog、Grant v2、运行上下文、配置工作区和 GrantEditor；以统一的学生默认解析覆盖真实调用入口，保持用户资料/偏好隔离和授权学习能力。

**Non-Goals:** 不改成新的配置架构或权限框架，不增加套餐、价格、订单、支付、计费、新管理员、网络防火墙或全面 Usage 改造；不迁移所有用户目录、不清理令牌、不重建索引、不恢复旧 Phase3 UI。本规划的桌面验证不新增手机实现或手机通过声明。

## Decisions

### 1. 角色管理边界与现有学习权限叠加

平台服务管理先检查当前身份为管理员；学习调用仍检查既有模型/资源/tool/learning policy。不能用“有 learner policy”作为管理门禁，也不能将所有 `/api/settings` 或 `/api/knowledge-bases` 一刀切为管理员：根 UI、个人偏好与授权资料操作要保留。

现有 `_require_settings_admin`、`require_admin`、setup `can_write(global)` 是首选复用来源。已有 admin 接口只回归，不复制配置或新造管理路由。管理员继续在 `/settings` 管理服务，用户授权继续在既有管理区域编辑，不新增第四个管理导航。

学生配置请求返回现有本地化 403；建议稳定业务码 `MODEL_CONFIG_MANAGED` 用于服务覆盖，默认缺失/失效使用 `DEFAULT_MODEL_UNASSIGNED` / `DEFAULT_MODEL_UNAVAILABLE`，最终落在现有错误 envelope 和 i18n 机制，不另造传输协议。schema 不合法仍保留现有 422。所有拒绝须先于读取敏感配置、外部测试、安装、写文件、注销和连接副作用。

替代方案：仅改导航成本低，但直接接口、工具和 loader 仍可覆盖配置，因此不足；重做 catalog/PathService 会扩大数据风险，现有共享 catalog 已适用。

### 2. 实际服务目录与权限矩阵

覆盖以当前 registry/runtime 实际服务为准，不只覆盖默认配置的一家 provider，也不新增 provider 功能。

| 服务族 | 现有来源和具体配置范围 |
| --- | --- |
| 主 LLM / task models | `services/provider_registry.py`、`services/config/provider_runtime.py`、`services/model_selection/tasks.py`；OpenAI/Anthropic/Gemini、Azure/OpenRouter、SiliconFlow/DashScope/DeepSeek/Volcengine 等代理/云端、custom 变体、vLLM/Ollama/LM Studio/llama.cpp 等本地绑定，以及 Codex/CodeBuddy/Copilot owner-bound。所有注册变体的 key/base_url/model/参数受同一管理约束 |
| embedding | `EMBEDDING_PROVIDERS`：openai、gemini、azure_openai、cohere、jina、ollama、vllm、lemonade、siliconflow、aliyun、custom、custom_openai_sdk、openrouter、opper；保留既有索引绑定约束 |
| 搜索 | `SEARCH_PROVIDERS`：none、brave、tavily、jina、searxng、duckduckgo、perplexity、serper、serply、firecrawl、doubao、bocha、zhipu、qianfan、aliyun_iqs；无 key 的服务也属于配置管理 |
| TTS / STT | `TTS_PROVIDERS` / `STT_PROVIDERS`；openai/openrouter/groq/siliconflow/azure_openai/vllm/custom，以及对应小米、MiniMax、火山语音、DashScope；语音学习输入与 voice 个人偏好不等于服务测试 |
| imagegen / videogen | 现有 DashScope、Volcengine、OpenAI、SiliconFlow、OpenRouter、Azure、custom/custom_chat 等相应注册绑定；模型、凭据、默认参数与启停均管理 |
| 解析 | MinerU、Docling、Tika、document-parsing 的服务地址/认证/引擎与安装、下载、测试、作业状态/取消；普通资料上传保留 |
| RAG / 外部知识 | PageIndex、IMA、LlamaIndex、GraphRAG、LightRAG、LightRAG server、WeKnora、Kiwix；引擎模式、URL/key、role models、indexing LLM、embedding、LlamaIndex reranker_model 和共享预算。reranker 是现有引擎参数，不新造独立付费服务 |
| MCP / CLI / 连接智能体 | deployment registry 和个人 HTTP MCP 的连接、OAuth、test/catalog/install；CLI install/remove/enabled 配置；local/remote subagent detect/sync/connect/disconnect及服务设置。既有 tool grants 的授权调用保留 |

权限矩阵中“学生使用”始终以已有授权及管理员服务可用为条件；“安全投影”不包含 key、URL、headers、环境变量、完整目录或测试诊断。

| 表面/入口 | 管理员读/写/删除 | 管理员测试/OAuth/安装 | 学生读 | 学生写/测试/认证 | 学生运行来源 |
| --- | --- | --- | --- | --- | --- |
| `/api/settings` 根、`/ui`、theme/language/sidebar 等 | 原能力 | 不适用 | 个人偏好；公共 UI 保持最小现有字段 | 仅个人 UI/学习偏好；reply language 独立 | 不改平台服务 |
| catalog、registry/apply、profile/preset/draft、network、provider/model options、task service | 原能力，已有 admin 保持 | test-provider/fetch-models/preview/tests/events/cancel/legacy system test 仅 admin | 默认引用及安全状态，禁止全量配置草稿 | 配置读写/删除/探测均拒绝 | admin catalog + 学生默认 |
| Codex/CodeBuddy 等 OAuth | 状态/模型刷新原能力 | start/complete/cancel/logout/refresh 仅 admin | 无个人服务状态/令牌 | 全部拒绝；callback 用 admin-owned state | owner-bound 不出借 |
| `/api/capabilities/settings`、memory 共享生成/预算配置 | 共享生成参数管理 | 仅现有 admin 能力 | 学习所需安全状态 | temperature/max_tokens/执行预算等拒绝；个人学习偏好保留 | server task 配置 + 主 LLM 默认 |
| RAG providers、各引擎 config、LightRAG GET/model-options、preflight、pipeline active-model、GraphRAG model-compatibility | 全量服务配置仅 admin | 探测/兼容性测试仅 admin | 已授权库状态/必要 readiness 投影 | URL/key/模型/共享参数拒绝 | admin 引擎/索引绑定 |
| KB create/config/reindex/indexing-policy/retry/外部 connect | 服务字段管理 | 外部 probe/connect 仅 admin | 自有/授权资料与脱敏库信息 | name/files/既有学习字段允许；非空服务覆盖拒绝 | server 按管理员绑定补齐 |
| `/api/settings/mcp` | 已整个 router admin，保持 | 已有 gate 保持 | 不返回 registry | 拒绝 | 按 grants 使用 |
| `/api/space/mcp` | 配置/secret/delete/catalog 管理 | authorize/callback/test/install 仅 admin | 已授权 deployment 的工具名称/状态，不加载个人 configs | 全部配置操作拒绝 | manager 不加载学生 legacy MCP |
| `/api/space/cli-apps` | install/delete/enabled 管理；保持现有 install gate | 原能力 | 已授予且可用的应用/安全状态 | 学生 enabled 配置收回；不暴露 catalog/host env | 现有 CLI grants 和受控运行配置 |
| `/api/subagents` | detect/sync/connections/config/create/remove 管理 | 连接配置仅 admin | 已授权连接安全状态 | 服务连接管理拒绝；原 UI 图标/颜色不当服务配置禁用 | 授权 message/学习使用保留 |
| setup / 首次引导 / 工具执行 | 原全局管理 | 现有 global job gate | 个人主题/语言选项；安全缺失提示 | 不返回 global current/options/jobs 或 credential 引导 | 受控工具内部 runtime，不透传覆盖 kwargs |

知识库的 Obsidian/MarginNote/本地文件夹等资料连接仍按原资源与路径规则处理；纯学习资料操作不因“connect”名称误禁。涉及平台外部凭据、服务地址和引擎选择的部分归管理员。`agent_config` 图标/颜色、允许工具范围内的学习选项、聊天 starters 等个人偏好也不误禁；它们不能启用原本未授权或管理员已停用的服务。

### 3. Grant v2 添加一个显式默认引用

保留原 `models.llm` 授权数组，新增顶层字段，不改变其他授权语义：

```json
{
  "version": 2,
  "models": {"llm": [{"profile_id": "shared-api", "model_ids": ["model-a", "model-b"]}]},
  "default_llm_selection": {"profile_id": "shared-api", "model_id": "model-a"}
}
```

缺失字段在读取时等价于 null；**不自动写回**。管理员可显式保存 null，表示暂不允许该学生发起需要主 LLM 的新执行。非空值只接受两个 ID，验证属于有效授权及实际 admin catalog、服务启用、非 owner-bound；既有 secret 拒绝、锁和原子写机制保留。取消默认授权时同次选新默认或显式清空；保存悬空默认直接拒绝，原授权不变。

服务删除/停用可使旧默认失效：运行时关闭调用，编辑器显示旧引用及原因，管理员手动修正；不静默批量修改 grants。资源加载失败禁保存，防止空目录覆盖授权。默认与授权属于同一未保存编辑状态：离页、切换学生、取消编辑均复用现有二次确认，继续编辑保留全部修改，确认放弃才共同撤销。个人 Codex、CodeBuddy、Copilot 等 owner-bound 不允许分配，即使历史 grant 已引用也拒绝执行。管理员自用不受学生默认限制。

推荐此方案：默认与用户实际授权处于同一可审阅、可原子保存的位置，改动最小。授权首项、全局 active 不能表达不同学生的分配，且顺序变化会隐式换模型；新增套餐/assignment 实体没有本阶段需求。

### 4. 服务端解析贯穿新执行，历史 ID 兼容但不生效

在现有 model access 与 scoped model selection 中复用一处学生默认解析。所有需要主 LLM 的学生执行按当前 user + grant + admin catalog 得到有效引用；provider runtime 取内部配置。不能以个人 profile merge、global active 或 first available 补缺省。

客户端及存量会话的 `llm_selection`、preferences/snapshot 的旧选择 ID、partner backup selection **忽略为路由输入**，由服务端有效默认替代；既有数据仍保存，不重写历史事件。学生 `/llm-options` 保持现有 `{active, options}` 可解析结构，但只给有效默认一个安全项及必要的默认状态，UI 不挂载选择器。输出可携带实际引用，不能误报请求中的旧 ID。

HTTP/WS/CoWriter/memory/partner 请求里实际服务覆盖（provider、key、base_url、headers、task ref、temperature、max_tokens、reasoning_effort、共享执行预算等）在相应受支持字段/嵌套 config 校验时拒绝。保留明确的学习配置，如题目、资料来源、输出长度意图和语言；不全禁 `config`，不扫描题干/上传正文中的字符串。任务型服务从服务器认可的 capability/task role 派生，学生不能直接提交任意 task ref。memory 的执行预算是运行配置，不作为学生个人服务设置。

共同调用点覆盖 request preparation、实际 executor dispatch、CoWriter agent、memory runner、partner runtime、共享 provider runtime 和工具 wrapper。入队前解析，派发/每次后续服务调用前复核最新授权及默认；角色上下文不能串用。已发出的外部请求不能追溯撤销，撤销后不再发起下一次调用。纯事件 replay 不重新解析生成，不发新请求，不改历史模型元数据。

Reason/Brainstorm 等 wrapper 对学生额外服务 kwargs 剔除并从内部 scoped runtime 读取受控参数；不能把 admin key/URL 注入工具 kwargs、可展示 trace 或错误投影。复用现有事件脱敏，但不能只依赖工具 definition 的 sensitive 标记，因为这些额外字段未声明。管理员参数能力仍沿现有规则。没有新 schema 框架；同类已存在的工具 service 覆盖在共享绑定/调用边界收敛，学习 query/context 保留。

替代方案：把旧模型 ID 直接全部403会阻断旧会话正常续聊；忽略 ID 而拒绝真正服务覆盖，既能兼容旧客户端又保证只能用分配默认。只在 request_preparer 修正会漏掉辅助入口和排队撤权，因此实际执行边界必须复核。

### 5. 配置读取、callback 与 legacy loader 各有边界

设置 store 根据已确认角色决定是否请求 admin catalog/draft，权限待确认时不预加载全量配置。学生仍读取根 UI；角色变更清理 admin 配置/测试状态缓存。learning surface 对个人偏好的合法路由继续放行，否则菜单保留也会产生403；不同 learner/普通用户均回归。

OAuth 管理入口直接 require_admin。公共 Codex/MCP callback 不强制登录 cookie，但必须验证 state 的发起 owner 当前仍为管理员、流程类型匹配、有效期、一次性消费、未取消，并在 token exchange/persist 前检查；旧学生 state 拒绝。沿用现有 state store，实施时若记录缺 owner 视为不可信，不自动补认管理员。

学生 runtime 不加载个人 model catalog/OAuth overlay 或 personal MCP configs；ensure/reload/重启/自动刷新同样受控。MCP 学生状态读取不先 ensure_scope 连接旧个人服务器。保留全部历史文件/令牌，不退出账号、不 revoke 上游、不删除配置。共享服务仍 admin 来源，UI/session/资料/memory 等仍 user 来源；绝不把所有 PathService 路径改到 admin。

setup 的 global 写/作业已有防线，复用即可；补齐 role-sensitive 激活、inspect 只返回个人项、隐藏 global 缺失/可选值/jobs 和 credential 卡片。对学生未配置服务只提示联系管理员。个人主题/界面与回复语言仍可管理，不将缺省语言变成模型参数编辑入口。

### 6. 原版组件复用与桌面状态

| 场景 | 复用来源与具体取舍 |
| --- | --- |
| 设置入口及深链接 | `settings-nav.ts` 的 adminOnly / `settings-access.ts` / `settings-pages.ts`；模型子页整体 admin，network/knowledge/capability 服务配置同步；extraPages、搜索、related tags、alias 都按同一可见性过滤 |
| 页面权限反馈 | `web/components/settings/SettingsPageContent.tsx` 原 permission loading/不可用；同时在 SettingsProvider/store 层停止非法预载，不只挡正文 |
| 管理员服务表单 | `ModelsWorkspace.tsx`、`TaskModelsWorkspace.tsx`、`ConnectionsEditor.tsx` 原 WorkspaceShell/RegistryControls/表单/测试状态；已有 catalogEditable 保留，不另造卡片 |
| 用户默认分配 | `web/features/multi-user/components/GrantEditor.tsx` 原 Models 区域：已授权列表旁增加一个“学生默认模型”单选；用两个 ID 匹配，原 dirty/fingerprint/savebar 同次保存，不添加新管理页 |
| 学生学习入口 | ChatComposer、CoWriterWorkspace、MemoryRunPanel、partners/new 的 ModelSelector 按角色不挂载；不留空行/徽章占位，管理员原交互保留 |
| KB 与连接 | CreateKbModal / EngineDetail / KbIndexVersionsSection 保留命名/上传/授权操作，去掉学生服务模型/URL/key；MCP、ConnectedAgents 保留授权状态与使用，管理控件仅 admin |
| 首次引导与缺配置 | SettingsStore tour、SpaceDashboard、SetupCredentialCard 移除学生 connect/Open settings/credential 路径，安全提示联系管理员；个人主题/语言引导保留 |

| 状态 | 文案/动作 | 内容及配置处理 |
| --- | --- | --- |
| 权限确认中 | 沿用 loading；不闪配置表单 | 不取 admin payload，无隐藏 Tab 项 |
| 学生访问配置页 | “此页面仅供管理员配置。你可以继续使用已分配的服务。” | 原不可用页，提供现有学习导航 |
| 无默认 | “管理员尚未为你分配默认模型，请联系管理员。” | 禁需要模型的发送，保留草稿和附件 |
| 默认失效 | “分配的模型当前不可用，请联系管理员调整。” | 无选择器/fallback，保留内容 |
| 服务暂不可用 | 安全失败提示与原重试 | 重新检查授权，不显示URL/key/原始上游错误 |
| 保存成功/失败 | 原 success/error/savebar；失败可重试 | 成功更新 dirty；失败保留编辑与原服务端值 |
| 资源加载失败 | 原错误/重试，禁保存 | 不清空授权或自动选首项 |
| 未保存时离页/切换学生/取消编辑 | 原二次确认，继续编辑/放弃 | 继续保留授权与默认；放弃共同撤销 |
| 权限在编辑中失效 | 原403反馈及角色刷新 | 不重试配置写入；清缓存、回到安全状态 |

08复核的桌面目标：1024×768 使用原窄两列布局无横溢；1280×720 原保存栏可见且不遮挡操作；1440×900 沿用最大正文宽及原三列密度。light/dark/glass/snow，保留原 Geist/Lora + CJK fallback、tokens、Button、focus/dialog；不把已删旧 Phase3 字体方案移入本 change。单选有标签/方向键，错误 alert 可读，隐藏项不进入 Tab。中文界面和独立回复语言保留。上述布局是待03真实浏览器验证的目标，尚未渲染通过。

### 7. 预计实施文件清单与调用边界

以下是供01/02审阅的预计到达范围，**不是本轮源码写入许可**；仅改存在的共用防线/实际调用点，已满足部分只回归。涉及额外文件由02说明必要性后交01调整窗口；不新建通用框架。

| 范围 | 具体文件 | 目的 |
| --- | --- | --- |
| 身份/权限/授权 | `deeptutor/api/routers/auth.py`、`multi_user.py`、`deeptutor/multi_user/grants.py`、`model_access.py`、`personal_models.py`、`learning_access.py` | admin 门禁、默认引用校验、owner-bound/个人 overlay、偏好放行；`api/main.py` 仅按实际 router 挂载核对 |
| 服务设置接口 | `deeptutor/api/routers/settings.py`、`system.py`、`capabilities_settings.py`、`memory.py` | 缺口、legacy tests、能力预算、个人偏好拆分，现有 admin 部分不重做；共享能力设置实际入口为 `capabilities_settings.py:27/34`，不是 capability 列表 router |
| 知识与连接接口 | `deeptutor/api/routers/knowledge.py`、`space_mcp.py`、`space_cli_apps.py`、`subagents.py` | 服务字段门禁/安全投影/授权学习；`mcp_settings.py` 既有 gate 回归 |
| 运行配置及所有新执行 | `deeptutor/services/config/provider_runtime.py`、`model_catalog.py`、`deeptutor/services/model_selection/llm.py`、`runtime.py`、`tasks.py`、`deeptutor/services/session/turns/request_preparer.py`、`executor.py`、`deeptutor/api/routers/co_writer.py`、`deeptutor/services/partners/model_runtime.py`、`deeptutor/core/turn_request.py` | 复用共享解析，覆盖请求、嵌套覆盖、任务和实际执行；不新增客户端选项 |
| partner/memory 实际派发核对 | `deeptutor/services/partners/runtime.py:500`、`deeptutor/api/routers/partners.py:450/767/1013`、`deeptutor/services/partners/commands.py:384`、`deeptutor/services/memory/consolidator/modes/audit.py:94` | 核对请求、命令、后台与audit派发是否经过共享resolver；已覆盖则只回归，确需修改由02列入最终文件窗口，不要求全部改动 |
| 工具/setup/MCP loader | `deeptutor/tools/builtin/__init__.py`、`deeptutor/agents/_shared/tool_composition.py`、`deeptutor/capabilities/setup/capability.py`、`binding.py`、`tools.py`、`deeptutor/services/mcp/manager.py` | 额外kwargs受控、内部凭据、学生引导和重载；setup `access.py`/`apply.py`、`runtime/registry/tool_registry.py`、`runtime/agentic/tool_dispatch.py` 以回归为主，已有防线保留 |
| 设置前端 | `web/features/settings/navigation/settings-nav.ts`、`settings-pages.ts`、`settings-access.ts`、`web/features/settings/store/SettingsStore.tsx`、`web/components/settings/SettingsPageContent.tsx`、`ModelsWorkspace.tsx`、`TaskModelsWorkspace.tsx`、`ConnectionsEditor.tsx` | 门禁/缓存/预加载，复用管理员表单 |
| 授权与共享类型 | `web/features/multi-user/components/GrantEditor.tsx`、`web/features/multi-user/types.ts`、`web/lib/llm-options.ts`、`llm-options-state.ts` | 显式默认与原保存，最小默认状态；若 API 改动，通过 `web/scripts/generate-contracts.mjs` 同步 `web/contracts/schema/openapi.json` 和 `web/contracts/generated/api.ts`，不手写生成文件 |
| 学习模型入口 | `web/components/chat/home/ChatComposer.tsx`、`web/features/chat/components/ChatWorkspace.tsx`、`web/features/chat/ChatStateAdapter.tsx`、`web/features/co-writer/components/CoWriterWorkspace.tsx`、`web/components/memory/MemoryRunPanel.tsx`、`web/app/(workspace)/partners/new/page.tsx` | 移除学生切换，保留旧请求兼容/默认状态/管理员能力 |
| 资源、连接和引导 | `web/components/knowledge/CreateKbModal.tsx`、`KbIndexVersionsSection.tsx`、`web/features/knowledge/components/engines/EngineDetail.tsx`、`web/components/agents/ConnectedAgents.tsx`、`web/components/space/SpaceDashboard.tsx`、`McpStoreSection.tsx`、`web/components/mcp/McpServerList.tsx`、`McpServerRow.tsx`、`McpServerForm.tsx`、`McpCatalogBrowser.tsx`、`web/components/chat/home/SetupCredentialCard.tsx` | 服务管理与授权使用分开；复用现有页面状态 |

表内共用目录下的短文件名与首项同目录；实施前02将最终实际完整路径提交01。i18n 文案仅落在对应现有模块的 zh/en 词条，先定位现有 key，禁止额外字体/主题/套餐资源、package/.env 或旧 change 改动。本轮规划写入清单为 `.openspec.yaml`、`proposal.md`、`design.md`、`tasks.md` 和 proposal 所列三个 `specs/*/spec.md`。

### 8. QA 证据与责任

| 责任/层级 | 必须证明 | 尚不能证明 |
| --- | --- | --- |
| 07规划 + 01整合 | 当前范围、规范/设计/tasks一致、OpenSpec strict；08只读方案意见已合入 | 不是实现授权、验收签名或线上质量通过 |
| 02实现窗口 | 最小源代码范围及原测试兼容；权限在副作用前生效；逐调用点自测 | 实现者自测不代03独立验收 |
| 03独立离线QA | admin、普通user、learner、custom、缺policy、auth关闭；两个学生异默认；HTTP/WS/工具/后台路径矩阵 | stub/mock 不证明实际 provider/OAuth/平台服务 |
| 03后续浏览器 | 三桌面尺寸/四主题、真实导航/深链接/权限等待、键盘与保存状态，新旧同条件截图 | 浏览器渲染不代设备/学生试用或真实外部调用 |
| 用户另行授权后 | 外部模型、OAuth、KB探测/连接及服务消耗的真实测试范围、次数、硬额度 | 本轮没有此授权；不自动启用、不消费 |

离线重点不是数量，而是独立断言：

1. admin 正常设置可用，学生全角色配置读写/delete/test/OAuth/install/legacy route 拒绝；fixture 的 HTTP/provider/token exchange/连接/job counter 均为0，磁盘无修改。覆盖 RAG 全引擎、active-model、preflight、GraphRAG兼容性、MCP、CLI enabled、subagents 和 capabilities settings，不能只测菜单。
2. 默认有效/缺失/删除/停用/撤权/owner-bound/非法 ID/secret/原子写失败；旧单/多模型 grant 均不猜默认。两个学生不同分配并发，缓存及 ContextVar 隔离。
3. 新消息、HTTP/WS、历史续聊、retry/regenerate、导入、排队、CoWriter、memory、partner/backup；旧ID忽略、真正服务覆盖拒绝，下一次执行复核；纯 replay 调用数为0。
4. Reason/Brainstorm 额外 kwargs、setup inspect/credential/job、旧学生 OAuth state 与合法管理员 state；管理员密钥/URL 哨兵值不得出现在学生响应、SSE/WS、tool trace、错误/日志投影。凭据在内部 runtime 读取，不在kwargs传递。
5. 旧个人 catalog/OAuth/MCP 同名冲突、restart/reload；文件字节/摘要保持、个人provider/连接调用数为0；偏好/会话/资料目录隔离、现有 KB/tool grants 与 embedding 固定约束不受损。
6. 学生个人 UI、回复语言、资料上传/查询和授权工具正常；未授予或停用仍不能用。浏览器覆盖先挂载 store 的请求、账号切换清缓存、深链接、无默认草稿/附件保留，以及授权/默认未保存时离页、切换学生、取消编辑的二次确认与保留/放弃行为。

优先复用/调整现有测试：`tests/multi_user/test_grants_and_settings.py`、`test_owner_bound_models.py`、`test_personal_codex_models.py`、`test_capability_access.py`、`test_learning_policy_http.py`、`test_learning_surface_map.py`、`test_tool_access.py`；`tests/api/test_settings_router.py`、`test_settings_model_capabilities.py`、`test_system_router.py`、`test_codex_oauth_scope.py`、`test_codex_oauth_callback.py`、`test_space_mcp.py`、`test_space_cli_apps.py`、`test_mcp_settings_auth.py`、`test_knowledge_router.py`、`test_knowledge_upload_guards.py`；`tests/services/model_selection/test_llm_selection.py`、`tests/services/config/test_provider_runtime.py`、`test_graphrag_lightrag_settings.py`、`tests/capabilities/test_setup_capability.py`、`tests/app/test_turn_application_service.py`、`tests/core/agentic/test_tool_dispatch_events.py`。新增边界测试优先在相应已有文件补充，避免只照抄实现断言。

前端复用 `web/tests/settings-continuous-navigation.test.ts`、`settings-context-ui-sync.test.ts`、`llm-options-state.test.ts`、`llm-options-transport.test.ts`、`co-writer-model-selection.spec.tsx`、`mcp-space-surface.test.ts`、`settings-agent-setup.spec.tsx`、`model-settings-workflow.spec.tsx` 及 existing rendered harness。必要检查为对应 pytest、contracts:check、typecheck、相关 node/unit、lint/i18n:check/build；由02/03在获批窗口执行并记录确切结果，本轮不把列出的命令写成已通过。

## Risks / Trade-offs

- [旧学生停止使用个人模型、旧grant无默认时无法发送] → BREAKING 明示；管理员逐用户显式分配，保留草稿和旧数据，不静默选首项。
- [后台路径或模型工具仍透传服务覆盖] → 在共用运行边界收敛，矩阵覆盖非HTTP路径及 dispatch 复核；未执行 exploit，不能宣称漏洞已修复。
- [封设置前缀造成个人偏好403] → 根UI与个人字段保留，更新实际 learning surface 映射并回归普通/learner，不把配置目录读权限授予学生。
- [服务端内部凭据被工具trace/异常带出] → 内部 scoped runtime 读取、不注入kwargs；哨兵秘值检查学生所有输出和日志投影。
- [兼容旧客户端忽略ID让界面误报模型] → 输出实际默认引用，当前前端移除学生选择器；历史消息保留当时元数据。
- [撤权后已发出的外部请求无法撤回] → 派发及后续调用前检查；在途请求边界明确记录，不声称撤销能追回消费。
- [现有索引绑定变化破坏查询] → 不自动迁移/重建，按原embedding固定约束使用，失效由管理员处理。
- [任意 exec/扩展的网络能力] → 保持现有授权、sandbox 和路径边界，禁止通过受控入口改服务设置；本方案不声称新增网络防火墙或阻断全部用户自写代码的互联网访问，不放宽原权限。
- [只读方案复核被当作视觉通过] → 08标只读；03浏览器、外部服务、真机、学生试用均另列未验。真实费用和日常启用待用户明确授权。

## Migration Plan

以下为后续获批时的操作顺序，本轮不执行：

1. 01提交完整方案和BREAKING说明供用户审阅；批准后才分配02实现、03独立QA与04版本窗口。用户确认规划不自动授权消费、部署或 Git。
2. 02保存可恢复的既有配置/grant基线，补充默认字段的兼容读取及原子验证，不批量改历史授权，不删除个人文件或注销账号。
3. 管理员在原GrantEditor检查可共享模型并逐用户明确默认；旧default缺失显示待分配。部署前列出未分配/失效用户和影响，不能为了上线自动赋值。
4. 离线矩阵与桌面QA通过后由01整合证据、限制和启用影响；真实调用/消费/上线由用户另行授权。不得把拟定测试集或预算建议当作额度批准。
5. 回滚使用已审阅版本和配置备份，不删除新增字段或学生历史数据。旧版本可能重新开放个人配置与模型选择，回滚前需明确这一边界恢复风险并按原版本权限核查；不擅自恢复旧 Phase3 UI、reset/clean/commit/push。

## Review Items

推荐整体采用：一个显式每用户默认、现有GrantEditor原子保存、已有管理防线补漏、历史个人配置保留但忽略。权限边界和无默认关闭调用已在specs定义，不留给工程猜选。

待01提交用户审阅：BREAKING兼容策略及最终实施窗口。待后续执行确定：部署前待分配用户清单、浏览器截图与真实服务验证环境；这些不改变当前规范。真实测试范围/硬额度、生产或日常启用未批准，真机/学生试用未验。Phase3 人工质量集和数学教学验收属于另行授权工作，本 change 不恢复或启用它们。
