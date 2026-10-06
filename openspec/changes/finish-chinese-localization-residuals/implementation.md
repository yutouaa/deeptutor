# 中文本地化残留实现记录

## 实现范围

- 三个内置 Persona 的 frontmatter 描述、Markdown 标题和正文已翻译为简体中文；名称、结构、行为约束、引用格式和占位符保留。
- `PersonaService.load_for_context()` 和 `load_visible_for_context()` 接受语言参数：`zh`/`zh-CN` 输出中文包装，英文及缺省兼容路径输出英文包装。executor 将持久化 payload.language 传入；已有用户 Persona 正文仍原样读取，seed 仍只复制缺失项。
- Persona 页面新建示例改为中文，未改布局、颜色、字体或组件结构。
- RAG 视觉资源的像素不可用、视觉来源不可用和图片附件说明按 `_language` 输出中文或英文；图片附件、来源 ID、失败状态及 LightRAG 引擎链路保持不变。

补充：已有工作区中与旧官方英文模板逐字一致的副本由后续 `refresh-persisted-persona-presets` 变更安全刷新；用户编辑过或来源不明的 Persona 仍不会被覆盖。

## 验证证据

- `rtk openspec validate finish-chinese-localization-residuals --strict`：通过。
- `pytest tests/services/persona/test_persona_service.py tests/services/rag/test_visual_assets.py -k "persona or visual_product_prompts or rag_tool_sends_exact or rag_model_payload"`：18 passed。
- `pytest tests/services/persona/test_persona_service.py tests/api/test_unified_ws_turn_runtime.py tests/services/session/test_capability_routing.py`：首次 39 passed、1 个运行时测试偶发失败；单独重跑 `test_turn_runtime_persists_llm_selection_in_turn_snapshot`：1 passed。该失败未重现，未改动其无关逻辑。
- `rtk npm run i18n:parity`：通过。
- `rtk npm run i18n:audit`：通过；en/zh/de 全部 100% used keys，审计列出的 13 个文件均为既有技术占位符或标识残留。
- `rtk npm run typecheck`：通过。
- 预设英文扫描仅保留 Persona 名称、引用格式 `[Author, Year]`、域名占位符 `[domain.com]` 等规格允许项。

## 验证边界与交接

本次只做静态、单元和 mock/fixture 验证，未调用真实模型、在线 API、付费服务、浏览器、真机或学生试用；不能据此宣称在线质量通过。既有 LightRAG、Trace、会话恢复改动未触碰。源码窗口现已释放给 03 做独立验收。
