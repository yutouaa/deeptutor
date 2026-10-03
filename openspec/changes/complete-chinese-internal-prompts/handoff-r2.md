# complete-chinese-internal-prompts 开发交接（r2）

## QA-001 修复

03 独立 QA 发现 P1：中文 schema 递归检查仍有 14 个嵌套参数描述为英文，集中在 `ask_user`、`workspace_present`、`mastery_quiz`、`mastery_build` 和 `mastery_revise`。根因是本地化函数只遍历 `properties`，没有进入数组 `items` 及其内部对象。

已修复 `deeptutor/i18n/tool_schema_i18n.py`：

- 递归遍历 `items`、`prefixItems`、`oneOf`、`anyOf`、`allOf`、`not`、条件 schema、`additionalProperties`、`patternProperties` 等嵌套节点。
- 数组 `items` 中的对象继续按字段名应用可审计中文映射；未登记字段使用中文安全 fallback `工具参数“{name}”。`。
- 英文 schema 保持原对象和原描述；中文只深拷贝并替换自然语言 description，工具名、参数名、类型、枚举、required 和结构不变。

新增回归测试覆盖数组 items → 嵌套 object → 数组 items → nested properties，并保留 provider schema 不变性检查。

## 验证

在仓库 `.venv-06` 中运行：

- 全注册表 zh/en 递归 smoke：`94/94 zh/en recursive smoke passed`。
- `pytest tests/i18n/test_complete_internal_prompts.py -q`：5 passed。
- `python -m compileall -q deeptutor/i18n/tool_schema_i18n.py tests/i18n/test_complete_internal_prompts.py`：通过。
- `openspec validate complete-chinese-internal-prompts --strict`：通过。
- `git diff --check`：通过。

本修复没有调用真实模型、API 或付费服务，也没有生成截图、日志、JSON 或主环境数据。上一份 `handoff-r1.md` 中关于缺少 `jsonschema` 的限制已由当前 `.venv-06` 复核解除。

## 在线边界与交接

provider 返回的原始 reasoning 仍不自动翻译，也不保证语言；公开展示继续使用既有 StreamEvent/ModelThinkingCard/TracePresentation 折叠路径。开发窗口已释放，请 01 安排 03 重跑 QA-001 及后续独立验收；提交和上游合并仍由 04 负责。
