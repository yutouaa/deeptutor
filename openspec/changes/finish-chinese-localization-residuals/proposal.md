## Why

当前默认中文界面仍会把内置 Persona、Persona 系统提示和知识库图片提示以英文或中英混杂方式送给用户/模型，因此“官方界面 + 中文补充”的交付边界尚未真正闭合。需要补齐这些残留，同时保持官方界面结构、主题和业务语义不变。

## What Changes

- 将三个内置 Persona 的描述、标题和正文改为简体中文，保留名称、Markdown 结构、引用格式和行为约束。
- 将 Persona 注入系统提示的包装语句和新建 Persona 的默认模板改为中文，并为中文默认语言提供可验证的本地化契约。
- 将 RAG 图片无法读取、图片附件说明及视觉资源不可用等运行时提示按会话语言本地化；中文会话不再出现中英混杂提示。
- 扫描 Persona 页面及相关服务的用户可见文案，补齐遗漏的中文资源；保留英文 locale、代码标识、URL、路径、模型名、协议字段、公式以及供应商原始错误文本。
- 补充离线单元测试和静态审计，不调用真实模型、在线 API、浏览器或付费服务。

## Capabilities

### New Capabilities

- `chinese-localization`: 默认中文会话中的 Persona、知识库视觉提示和相关用户可见文案本地化契约。

### Modified Capabilities

- 无。

## Impact

- 影响 `deeptutor/services/persona/presets/`、`deeptutor/services/persona/service.py`、`deeptutor/tools/builtin/__init__.py`、Persona 页面默认模板和中文 locale 资源。
- 影响 Persona 服务测试、RAG 工具测试及中文文案静态审计；不增加依赖，不修改官方 UI 布局、主题或 LightRAG 视觉资产链路。
- 现有已持久化的用户自定义 Persona 正文不会被静默翻译或覆盖；新版本会从模板和默认创建内容开始提供中文。
