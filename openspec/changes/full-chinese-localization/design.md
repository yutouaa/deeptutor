## Context

官方 v1.6.12（HEAD `ef2d9e5c`）已有成熟的 Web i18next 资源、`t()` 调用、locale parity/audit 脚本、后端 `deeptutor.services.i18n` 消息表、能力 prompt 的 `en/zh` 文件和 `StatusI18n`。基线检查显示 Web `en/zh` key parity 已通过，zh 的 3910 个已用键均有条目，但静态扫描仍发现 16 个含英文的直接 UI literal；zh catalog 中有 68 个与英文值相同的键，其中大部分是技术词或品牌名。CLI 与少数 API router 仍直接输出英文。

## Goals / Non-Goals

**Goals:**

- 让中文默认模式的产品文案、错误、状态和能力阶段提示走现有翻译边界。
- 以覆盖矩阵记录发现范围和技术词排除项，便于 01/03 复核。
- 保持英文 locale、协议稳定性、插值占位符和现有 UI 视觉不变。

**Non-Goals:**

- 不改业务逻辑、路由、数据结构、模型调用、视觉设计或依赖。
- 不翻译代码、命令/选项、URL、包名、模型/供应商/品牌名、日志/堆栈、用户输入和技术字段值。
- 不调用真实模型、付费 API，不把机器翻译用于英文 locale。

## Decisions

### 1. 复用现有 locale 与 status 载体

Web 继续使用 `web/locales/{en,zh}/app.json` 和现有 `t()`；能力阶段继续使用各模块 `prompts/{en,zh}` 与 `StatusI18n`；后端面向用户的短错误消息继续扩展 `deeptutor/services/i18n.py`。不新增翻译框架或第二套 key 解析规则。

### 2. 先修直接 UI 文案，再补 catalog 值

把 `web/scripts/i18n_audit.mjs` 发现的可翻译 literal（语言选择、单位说明、用户提示）改为现有 `t()` key；URL、示例值、文件名、模型名、Redis、L1/L2/L3、SVG/HTML 等保持原样并写入排除清单。对 catalog 中仍为英文的产品标签补充中文值，品牌和协议术语保留原文。

### 3. 后端/CLI 按用户语言选择消息，不重写异常诊断

将面向用户的固定错误、成功和交互提示接入现有 `services.i18n.t()` 或既有 banner label 表，并从当前 UI/响应语言解析中文。异常对象、供应商返回、文件路径、命令和堆栈作为诊断数据原样保留；API 错误代码与响应字段不变。

### 4. 覆盖矩阵与验证入口

在本变更目录维护矩阵，按入口和类别记录当前发现、处理方式、排除原因和验证命令：

| 入口/类别 | 基线发现 | 处理路径 | 验证 |
| --- | --- | --- | --- |
| Web locale | `web/locales/en,zh/app.json` 5273 键，parity 已通过；产品标签已补齐中文 | 翻译产品标签；保留技术词并列入 allowlist | `npm run i18n:parity`、`npm run i18n:audit -- --strict`、locale tests |
| Web 直接 literal | audit 基线发现 16 个文件；修复语言选项、使用量单位和 dynamic capability label 后剩 13 个技术/输入值文件 | 可见产品文案改为 `t()`；技术/示例值保持并登记 | `npm run i18n:audit -- --strict` |
| CLI | QA FCL-03-CLI-001 发现顶层/分组标题虽已中文，但子命令 docstring、Argument/Option help 仍大量英文；范围覆盖 `deeptutor_cli/main.py` 及各注册模块 | 复用 `services.i18n.t()` 和已有 banner 语言解析，覆盖所有 Typer 分组、子命令、docstring、Argument/Option help；命令名、选项语法、模型名、路径和异常原文保留 | 中文/英文全命令 help smoke、locale key parity、`py_compile` |
| API 错误 | 部分 router 使用硬编码 `HTTPException(detail=...)` | 固定面向用户文本进入后端消息表；统一 HTTPException handler 保持状态码/字段，动态技术异常保留 | 消息 key/占位符测试；真实路由联调留待完整依赖环境 |
| 能力状态 | 现有 status prompt 多数已有 en/zh；缺失项回退默认英文 | 补齐对应 zh status key，保留阶段协议值 | capability status tests、中文 fixture |

#### 基线文案明细

- Web 直接 literal：`web/app/(auth)/login/page.tsx`、`web/app/(auth)/register/page.tsx`（邮箱示例，属于用户输入格式）；`web/app/(utility)/avatar-preview/page.tsx`（`px` 单位）；`web/app/(workspace)/partners/new/page.tsx` 与 `web/components/partners/PartnerConfigure.tsx`（语言选项中的 `English`/`中文`，其中 English 需接入 locale）；`web/components/mcp/McpServerForm.tsx`（服务器名、`npx`、工作目录和 URL 示例）；`web/components/memory/MemoryGraph.tsx`（L3 层标识）；`web/components/memory/MemoryRunPanel.tsx`（排版分隔符）；`web/components/partners/SoulEditor.tsx`（`SOUL.md` 文件名）；`web/components/settings/ConnectionsEditor.tsx`、`web/components/settings/ServiceConfigEditor.tsx`、`web/components/settings/VoiceModelFields.tsx`（API key、模型、尺寸和供应商参数示例）；`web/features/co-writer/components/CoWriterWorkspace.tsx`（数学符号）；`web/features/runtime-status/TurnCoordinationSettings.tsx`（Redis 品牌）；`web/features/settings/sections/DataMigrationSettingsSection.tsx`（MB 单位）；`web/features/settings/sections/UsageSettingsSection.tsx`（tokens 单位标签，需翻译）。
- CLI 直接输出：`deeptutor_cli/main.py`、`common.py`、`book.py`、`chat.py`、`doctor.py`、`init_cmd.py`、`kb.py`、`memory.py`、`notebook.py`、`partner.py`、`plugin.py`、`provider_cmd.py`、`session_cmd.py`、`skill.py`；类别为帮助、交互提示、进度、成功/失败和取消反馈，命令/选项/路径/异常原文保留。
- API 固定错误：`deeptutor/api/routers/attachments.py`、`book.py`、`co_writer.py`、`courses.py`、`dashboard.py`、`file_library.py`、`file_preview.py`、`imports.py`、`knowledge.py`、`marginnote4.py`、`mastery_path.py`、`memory.py`；类别为 not found、invalid、permission 和 operation 状态，动态异常和标识符保留。
- 能力状态：`deeptutor/agents/math_animator/capability.py`、`question/capability.py`、`question/pipeline.py`、`visualize/capability.py`、`research/pipeline.py`、`loop/pipeline.py`、`loop/agent_loop.py`、`loop/ask_user_drafts.py`、`deeptutor/capabilities/audio_overview/capability.py`、`explore_context/explorer.py`；优先检查已有 `StatusI18n` 使用点，新增或修正对应 `prompts/{en,zh}` 的固定阶段文案。

#### 技术词逐类排除理由

| 允许保留的英文 | 排除理由 |
| --- | --- |
| `AI`、`LLM`、`TTS`、`MCP`、`API` | 行业协议/能力缩写；翻译会改变用户识别配置项和接口名称的能力。 |
| `Redis`、`GitHub`、`YouTube`、`GeoGebra`、`Docling`、`MinerU`、`LiteParse`、`Tika`、`Chart.js`、`OpenAI`、`Anthropic` | 产品、服务或供应商品牌名，必须与外部文档和配置一致。 |
| `SVG`、`HTML`、`Markdown`、`Mermaid`、`Python`、`L1/L2/L3` | 文件/语言/渲染格式或内部记忆层标识；是用户需要识别的技术值而非产品文案。 |
| 模型名、provider 名、`gpt-4o`、`alloy`、`volc.bigasr.auc_turbo`、`sk-...`、尺寸、邮箱和 URL 示例 | 用于配置格式和输入示范，翻译会使复制、校验或提交失效。 |
| `SOUL.md`、`*.md`、`docs/`、`main`、`tokens` 字段、协议字段、命令/选项 | 文件名、路径、代码/协议标识或机器可读字段；仅翻译其外围说明。 |
| `px`、`MB`、`Σ`、`·`、`OK` | 单位、数学/排版符号或通用协议状态；不承担自然语言说明。 |
| URL、包名、日志/堆栈、用户输入和供应商返回的异常原文 | 必须保持诊断、跳转、复制和审计语义不变。 |

### 5. 明确技术词排除清单

允许在 zh 页面或输出中保留：`AI`、`LLM`、`TTS`、`MCP`、`Redis`、`SVG`、`HTML`、`Markdown`、`Mermaid`、`Python`、`GitHub`、`YouTube`、`GeoGebra`、`Docling`、`MinerU`、`LiteParse`、`Tika`、`Chart.js`、`OpenAI`/`Anthropic` API 名称、模型/供应商名、`L1/L2/L3`、`API`、URL、文件扩展名、命令/选项、协议字段、日志/堆栈和用户提供内容。凡保留项必须在矩阵中有来源和理由。

#### 交付后扫描结果

- Web `en/zh` 使用键为 `3913/3913`，`npm run i18n:parity` 通过；`npm run i18n:audit -- --strict` 通过。
- 严格扫描仍列出 13 个文件，但全部命中 `TECHNICAL_LITERAL_ALLOWLIST`：邮箱/URL/路径示例、模型和 API 示例、`SOUL.md`、`L3`、`Redis`、单位及排版/数学符号；新增自然语言 literal 会使 synthetic strict test 失败。
- 新增后端固定消息键覆盖附件、Book、Course、文件预览、权限/认证、记忆和掌握路径等常见错误；未知供应商异常、路径、标识符和堆栈继续原样返回。
- FCL-03-CLI-001 修复要求覆盖 `deeptutor_cli/main.py`、`book.py`、`chat.py`、`config_cmd.py`、`doctor.py`、`init_cmd.py`、`kb.py`、`memory.py`、`notebook.py`、`partner.py`、`plugin.py`、`provider_cmd.py`、`session_cmd.py`、`skill.py`、`workspace_cmd.py` 的注册命令和参数帮助；不得只修 QA 报告中的示例命令。
- FCL-03-CLI-001 已实现：`services.i18n.localize_typer_help()` 在所有注册完成后递归覆盖 root、13 个分组（含 `skill`/`skills` alias）的 57 个唯一 command/callback，并处理 callback、子命令及 `Argument`/`Option` help；多行 docstring 保留尾部换行。完整命令树的中英文 `--help` smoke 由 `tests/cli/test_cli_full_help_smoke.py` 固定执行。
- FCL-03-CLI-002/003 修复设计：Typer 原始 callback docstring、`CommandInfo` 和 `ParameterInfo.help` 作为不可变英文基线保存；每次渲染先回到基线，再按目标语言生成显示值，避免同一解释器 zh→en 残留中文。对 `skill.py` 中历史中文的 login/logout/update 文案提供集中式英文基线映射，保留源文件和命令行为，`skill`/`skills` 两个 alias 共用同一结果。

## Risks / Trade-offs

- [动态异常文本可能包含英文供应商原文] → 只翻译固定外壳，不改异常 payload，并在测试中区分用户消息与诊断字段。
- [CLI 启动早于用户设置加载] → 沿用现有默认语言解析；无法确定语言时保持英文并记录为明确边界，不伪造中文。
- [静态扫描会捕获技术示例和单位] → 使用小范围、可审查的排除清单，避免关闭整个 audit。
- [非 zh locale 的部分覆盖] → 只要求 en/zh parity；fr/de/uk 继续沿用现有 fallback 规则，不在本变更中扩大翻译范围。
- [Typer 对象原地修改导致语言切换残留] → 保存每个显示对象的原始文本并按目标语言重建；同进程测试覆盖 zh→en，独立进程测试覆盖 8 个 skill/skills 入口。

## Migration Plan

先提交 locale/代码变更与覆盖矩阵，再运行 Web parity/audit、类型检查、相关单测和 CLI/API 中文 smoke。回滚只需还原本变更涉及的 locale、i18n 调用和测试文件；不涉及数据库或数据迁移。

## Open Questions

无。品牌与技术词边界、中文默认行为及验收命令已在 spec 和矩阵中固定。
