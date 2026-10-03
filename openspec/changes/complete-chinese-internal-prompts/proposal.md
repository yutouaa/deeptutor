## Why

前一轮本地化补齐了部分能力动态提示，但静态扫描仍发现 reason/brainstorm、视觉图像、子代理、LLM 默认提示、系统诊断和大量工具 schema 的英文自然语言。与此同时，应用原有的可折叠公开 thinking/阶段进度被一刀切隐藏，用户无法继续查看产品明确提供的活动轨迹。

## What Changes

- 审计并本地化应用自有内部自然语言提示：中文模式使用简体中文，英文模式保持英文；用户值和技术语法原样保留。
- 将 reason 改为选定语言的简洁公开结论/理由指令，移除显式输出完整 reasoning chain 的要求；不把隐藏私有 CoT 作为产品输出。
- 为工具 schema 的描述和参数说明增加语言上下文，覆盖内置工具及 capability tools，并保持名称、类型、JSON 结构和枚举值不变。
- 恢复已有安全的可折叠公开 thinking/阶段进度展示，包括 `ModelThinkingCard`、Reasoning steps、Thought 区段；provider 原始 reasoning 不自动翻译，在线语言一致性仍需实测确认。
- 新增离线测试、OpenSpec 交接和完整验证记录；不调用真实模型、在线 API 或付费服务。

## Capabilities

### New Capabilities

- `complete-internal-prompt-localization`: 覆盖应用自有动态提示、LLM 默认提示和工具 schema 的中英文契约。
- `public-reasoning-trace-language`: 恢复现有可折叠公开思考/阶段进度路径，并明确 provider 原始 reasoning 的语言边界。

### Modified Capabilities

- 无（当前仓库没有登记的主规格；本变更新增行为契约）。

## Impact

- 后端：reason/brainstorm、reading figure、subagent、LLM client/factory、system router、tool protocol/registry 和工具 schema 本地化层。
- Web：助手回复、子代理转录、trace presentation、伙伴组侧板和相关 locale。
- 测试：新增 prompt/schema 全注册表语言回归、reason 约束、公开 trace 恢复测试。
- 不新增依赖，不改变工具名称、参数类型、协议 JSON、模型调用策略或数据存储；不修改 `.env`、锁文件、QA 材料或主环境数据。
