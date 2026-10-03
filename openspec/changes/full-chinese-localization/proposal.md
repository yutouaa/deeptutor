## Why

DeepTutor 的中文界面已经覆盖大部分 Web 翻译键，但默认中文模式仍会从少量直接写死的英文 UI 文案、未本地化的 CLI/API 提示和能力状态中回退。现在基于官方 v1.6.12 基线统一收口，可以让中文用户在 Web、CLI、API 和能力流程中获得一致的简体中文提示，同时保留英文 locale 和必要的技术原文。

## What Changes

- 建立可审查的英文文案覆盖矩阵，区分可翻译的产品文案与必须保留的技术词、协议字段、URL、包名、模型/供应商/品牌名、日志/堆栈和用户输入。
- 补齐 `zh` Web locale 中仍为英文的用户可见标签，并将直接写死的语言选择、状态、单位说明等 UI 文案接入现有 `t()` 结构。
- 扩展现有后端 i18n 与能力状态文案，使中文请求使用自然、统一的简体中文错误、状态、阶段提示；英文 locale 保持原有语义。
- 统一 CLI 帮助、交互提示、成功/失败反馈和 API 面向用户的错误提示的中文路径，不翻译命令、选项、协议字段、异常原文和日志。
- 增加 locale key parity、插值占位符、中文回退和直接 UI 英文扫描的验证，确保 zh 默认模式没有未解释的英文回退。

## Capabilities

### New Capabilities

- `localized-user-experience`: 覆盖 Web、CLI/API 与能力流程的用户可见文案本地化契约，以及中文默认模式下的回退和技术词边界。

### Modified Capabilities

无。仓库当前没有已注册的基线 capability spec；本变更新增统一的本地化行为契约。

## Impact

- Web：`web/locales/{en,zh}`、现有 `t()` 调用点、i18n audit/parity 脚本及相关测试。
- 后端与能力：`deeptutor/i18n/`、`deeptutor/services/i18n.py`、能力 prompt/status locale、API router 的用户错误文本。
- CLI：`deeptutor_cli/` 的 Typer 帮助、交互提示和 Rich 输出，复用现有语言设置和 banner 文案体系。
- 文档与测试：变更目录内的覆盖矩阵、技术词排除清单、静态扫描和 locale/类型测试。
- 不新增依赖，不修改业务流程、视觉设计、`.env`、构建产物、CodeGraph 数据库或英文 locale 的产品语义。
