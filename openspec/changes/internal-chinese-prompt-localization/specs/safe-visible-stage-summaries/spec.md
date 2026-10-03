## Purpose

为用户提供本地化且安全的能力进度信息，只呈现可解释的高层阶段摘要，不泄露模型隐藏链式思考或原始 reasoning token。

## ADDED Requirements

### Requirement: Visible stage summaries are localized

Web 用户可见的能力阶段、状态、工具活动和恢复提示 SHALL 通过现有 i18n 选择中文或英文。中文模式 MUST 使用简体中文；英文模式 MUST 保持英文；摘要可以包含安全的工具名称或阶段标识，但不得把原始模型思考文本作为摘要。

#### Scenario: Chinese stage summary

- **WHEN** 中文会话处于研究、阅读、观看、辅导、子代理或伙伴活动阶段
- **THEN** 用户看到的是中文阶段/状态摘要，并保留必要的非自然语言技术标识

#### Scenario: English stage summary

- **WHEN** 英文会话处于相同阶段
- **THEN** 用户看到的是英文阶段/状态摘要，且不出现为中文新增的文案

### Requirement: Hidden reasoning is never rendered as user content

用户界面 SHALL 丢弃 `<think>` 段、隐藏 thinking 字段和 reasoning token 的原始正文，不得在助手回复、子代理转录、追踪详情、研究摘要或伙伴侧板中渲染这些内容。系统仍可显示“处理中”、阶段名、工具名和成功/失败等高层状态。

#### Scenario: Assistant response contains think segment

- **WHEN** 流式助手内容包含 `<think>...</think>` 与普通回答
- **THEN** 用户仅看到普通回答和安全状态，不看到 think 段正文

#### Scenario: Trace contains reasoning event

- **WHEN** 追踪流包含 thinking 或 reasoning 事件
- **THEN** 用户看到本地化的高层阶段状态（如有），原始 reasoning 文本不出现在页面或摘要中

#### Scenario: Stop or failure preserves safe content

- **WHEN** 流在停止或失败时中断
- **THEN** 已有的普通回答正文和安全错误/恢复状态按原语义保留，未完成的隐藏推理正文仍不可见
