## 1. 盘点与语言入口

- [x] 1.1 扫描应用自有 prompt、工具 definition/parameter、默认 LLM prompt 和诊断 prompt，生成可审计覆盖清单并确认 no-network 边界
- [x] 1.2 设计并验证 registry/build、tool runtime、LLM factory/client 的语言传递，英文默认行为保持兼容

## 2. 应用自有内部提示

- [x] 2.1 本地化 reason、brainstorm、reading figure、subagent、LLM 默认 prompt 和 system health diagnostic，验证中文/英文与动态值保留
- [x] 2.2 移除 reason 的完整 chain 输出要求，改为简洁公开结论/理由，验证 prompt 不再包含目标短语

## 3. 工具 schema

- [x] 3.1 让 ToolRegistry/scoped registry 按语言构建 schema，覆盖内置与 capability tool 描述和参数说明，保持 JSON 结构不变
- [x] 3.2 为 solve、reading、course study、mastery、IMA、MarginNote 4、Obsidian 等扫描命中工具补齐静态映射或安全 fallback，并运行全注册表 zh/en smoke test
  - 修复后在 `.venv-06` 完成 94/94 zh/en 递归 schema smoke；递归覆盖 `items`、嵌套 `properties`、组合 schema 和其他嵌套对象/数组节点。

## 4. 公开 trace 恢复

- [x] 4.1 恢复 AssistantResponse、SubagentRunTranscript、TracePresentation、GroupSidePanel 的已有可折叠 thinking/reasoning/Thought 路径，不复制隐藏助手 CoT
- [x] 4.2 保证应用自有阶段/状态使用 zh/en i18n，测试 provider 原始 reasoning 仅保持原文边界

## 5. 验证与交接

- [x] 5.1 运行 focused pytest、Web focused tests、i18n、typecheck、compile、OpenSpec strict 和 diff check；记录环境限制
  - focused checks passed; full registry smoke now passes 94/94 after the recursive fix.
- [x] 5.2 更新 tasks 和单份中文 handoff，向 01 报告范围、测试、provider 在线语言边界和复跑入口，释放开发窗口
