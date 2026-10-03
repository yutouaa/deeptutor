## Context

当前工具协议只让 `get_prompt_hints` 接收语言，`ToolDefinition` 和 registry schema 默认使用静态英文；部分工具有 zh hint 文件，但参数 schema 仍是英文。LLM factory/client 的默认 system prompt和数个诊断/工具提示也没有语言入口。前一变更在渲染边界过滤了所有 thinking，超出了本次需要保留的应用公开折叠路径。

## Goals / Non-Goals

**Goals:**

- 以服务端语言上下文本地化应用拥有的 prompt 和 schema 文案，并让完整 registry schema 可比较验证。
- reason 只请求简洁结论/必要理由，不要求完整思维链。
- 恢复现有公开折叠 trace 组件，继续过滤任何真正私有的助手 CoT。
- 保持协议、工具签名、技术值和英文行为兼容。

**Non-Goals:**

- 不用模型自动翻译，不改 provider 返回的原始 reasoning，不承诺在线 provider reasoning 的中文化。
- 不新增工具、不改工具名/参数类型/JSON 结构，不改变模型、API、付费调用或权限。
- 不做浏览器在线集成、质量集或真实后端验收。

## Decisions

1. **集中式 schema 本地化层。** `ToolRegistry.build_openai_schemas` 和 scoped registry 接收 `language`，在生成 JSON schema 后通过静态、可审计的工具/参数映射本地化描述；未列出的动态外部工具保留其技术值并使用明确的中文工具标签，不改变结构。这样不用修改所有工具类的抽象签名。
2. **服务端注入 reason 语言。** 工具运行时通过现有 `_language`/`context.language` 注入，reason/brainstorm 函数只读取该值；它不出现在模型可控 schema 参数中。
3. **默认 system prompt 只在未显式提供时本地化。** factory/client 接收语言元数据并替换默认 helper 文案，显式业务 system prompt 原样交给其已有语言选择链路。
4. **恢复公开折叠组件。** 恢复前一变更对 `AssistantResponse`、`SubagentRunTranscript`、`TracePresentation`、`GroupSidePanel` 的过滤改动；保留阶段摘要不再使用真正私有字段的路径，并由测试区分应用公开 trace 与隐藏 CoT。

## Risks / Trade-offs

- [工具数量多、映射遗漏] → 对完整注册表做 zh/en 结构及描述语言 smoke test，并对未映射项使用可审计中文 fallback；外部 provider schema 只保留技术值并标记边界。
- [恢复 trace 误显私有内容] → 只恢复已有 StreamEvent/ModelThinkingCard 路径，禁止新增私有字段复制；focused UI/source tests 检查渲染入口。
- [默认 prompt 的调用方未传语言] → 默认保持英文并保留显式参数兼容；真实中文 turn 由 `_language` 注入。

## Migration Plan

先完成 OpenSpec 规划和静态审计，再实现语言辅助、schema registry 入口、prompt 修复和 UI 恢复；运行离线测试、typecheck、i18n、compile 和 OpenSpec validate。回滚时只恢复本变更文件，不涉及数据或协议迁移。
