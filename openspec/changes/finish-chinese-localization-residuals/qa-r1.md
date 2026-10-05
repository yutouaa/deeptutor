# 03 独立 QA：中文本地化残留

日期：2026-10-05
冻结基线：`a7c2b18773dafc8b4e0a8391d8c6162cfc556da4`

## 结论

本轮离线验收通过，未发现 Persona 本地化或 RAG 视觉提示切换的功能性回归。`quality_approved=false` 仅表示真实模型/API、浏览器、真机和学生试用仍未验收；不把离线结果写成在线质量通过。

## 执行证据

- `rtk openspec validate finish-chinese-localization-residuals --type change --strict --no-interactive`：通过。
- `tests/services/persona/test_persona_service.py` 全量：`15 passed`。
- Persona 与 RAG 视觉提示聚焦测试：`18 passed, 11 deselected`，覆盖中文/英文包装、中文 RAG 像素不可用提示、视觉提示、附件与来源字段保持、模型 payload。
- 交接中记录的 `npm run i18n:parity`、`npm run i18n:audit`、`npm run typecheck`：均通过；本轮未重复长跑。

静态核对确认：三个内置 Persona 的描述、标题和正文为简体中文；`load_for_context`/`load_visible_for_context` 接收 `zh`/`zh-CN`，英文和缺省路径保留英文包装；用户自定义 Persona 正文仍原样读取；RAG 使用 `_language` 切换中文/英文提示，图片附件、来源 ID、失败状态和 LightRAG 链路未改变。

## 证据边界

| 类型 | 状态 |
| --- | --- |
| Python 单元测试 | 已执行，15/15 与 18/18 通过 |
| fixture/mock | 已执行 |
| 真实业务 API / 真实模型 / 付费服务 | 未执行 |
| 浏览器、console/network、响应式视口 | 未执行 |
| WebKit、真机、学生试用 | 未执行 |

未登记产品缺陷。`tasks.md` 的 4.1、4.2 证据边界成立；不批准模型、费用或在线教学质量签收。
