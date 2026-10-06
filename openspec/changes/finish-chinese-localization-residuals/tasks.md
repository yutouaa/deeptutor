## 1. OpenSpec 与范围核对

- [x] 1.1 核对 `proposal.md`、`design.md` 与中文本地化边界一致，并通过 `openspec validate --change finish-chinese-localization-residuals --strict`
- [x] 1.2 对照现有未提交 LightRAG/chat 改动建立文件窗口，确认只改产品自有文案，不改视觉资产、流式恢复或官方 UI 主题

## 2. Persona 本地化

- [x] 2.1 将三个内置 `PERSONA.md` 的描述、标题和正文翻译为简体中文，保留名称、Markdown 结构和行为约束；用 Persona 服务单元测试验证可解析、可种子、可渲染
- [x] 2.2 将 Persona 系统提示包装和新建 Persona 默认模板本地化，并覆盖中文/英文显式语言路径；运行对应 Python 与 Web 单元测试
- [x] 2.3 审计 `/space/personas` 页面及中文资源的遗漏产品自有文案，补齐必要条目；运行 `npm run i18n:parity`、`npm run i18n:audit` 和相关类型检查

## 3. RAG 运行时提示

- [x] 3.1 将 RAG 视觉资源的产品追加提示按 `_language` 本地化，保持图片附件、来源 ID、失败状态和 LightRAG 视觉逻辑不变；补充中文/英文离线测试
- [x] 3.2 扫描本次范围的产品自有英文自然语言残留，确认技术标识、URL、路径、模型名、公式和供应商原文属于允许项，并运行聚焦 pytest

## 4. 独立验收交接

- [x] 4.1 完成离线验证记录，区分静态、fixture/mock、真实模型/API、浏览器、真机和学生试用证据；不得以离线结果宣称在线质量通过
- [x] 4.2 源码窗口完成后释放给 03，等待独立 QA 报告并根据报告更新 OpenSpec 状态
