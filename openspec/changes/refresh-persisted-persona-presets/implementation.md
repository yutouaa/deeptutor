# P3-dev-r5 实现记录

## 已实现

- 在 `PersonaService.seed_presets()` 中登记 teacher、peer、research-assistant 三个旧官方模板的 SHA-256 字节指纹。
- 已存在的 Persona 目录只有在 `PERSONA.md` 的 UTF-8 正文精确匹配旧模板时才刷新为当前打包模板；比较前仅规范化 `CRLF/CR` 到 `LF`，因此 Windows 换行不会阻断迁移，用户编辑、未知内容、缺失文件和读写异常均保持原样或按单文件跳过。
- 新安装仍沿用原有缺失预设复制路径；刷新后的第二次执行不会再次写入，迁移返回值也保持幂等。
- 新增精确匹配一次刷新、幂等和用户编辑保护测试。

## 离线验证

- `pytest -q --basetemp=.pytest-tmp-persona tests/services/persona/test_persona_service.py`：17 passed，覆盖 CRLF 旧副本刷新、幂等和用户编辑保护。
- `openspec validate refresh-persisted-persona-presets --strict`：通过。
- `git diff --check`：通过。

测试使用临时 Persona 根目录；本次没有修改 `data/user/workspace/personas/` 或其他运行时数据。

## 验收边界

本交付只覆盖源码和离线测试。真实模型、真实 API、浏览器、WebKit、真机、学生试用和线上账号隔离未在本窗口验证，需由 03 独立复验；不得据此标记 `quality_approved`。
