# 交接 03：persisted-persona-refresh

## 开发结果

02 已完成安全迁移实现：`seed_presets()` 只接受三个登记的旧官方 SHA-256 指纹，比较时将 UTF-8 文本的 `CRLF/CR` 规范化为 `LF`，匹配后写入当前中文打包模板；其他现有内容不覆盖。源码变更限于 `deeptutor/services/persona/service.py`、`tests/services/persona/test_persona_service.py` 和本 change 文档。

## 复跑入口

```powershell
$env:PYTHONPATH='.'
.\.venv-06\Scripts\python.exe -m pytest -q --basetemp=.pytest-tmp-persona tests/services/persona/test_persona_service.py
openspec validate refresh-persisted-persona-presets --strict
git diff --check
```

## 请 03 独立确认

1. 以隔离临时根目录验证 LF/CRLF 旧副本精确刷新、第二次运行无写入、用户编辑内容保护。
2. 检查本 change 之外没有因本项新增业务文件或运行时数据变更。
3. 记录真实模型/API、浏览器/WebKit、真机和学生试用均未验；不要把离线 17/17 记为在线签收，也不要设置 `quality_approved=true`。

02 已释放源码窗口，等待 03 独立验收和 01 后续门禁处理。

## 03 独立 QA（2026-10-05）

独立复跑 Persona 全量测试为 `17 passed`；OpenSpec strict 和 `git diff --check` 通过。隔离测试覆盖旧模板精确刷新、第二次无写入和用户编辑保护，未发现功能回归。详见 [qa-r1.md](qa-r1.md)。

`quality_approved=false` 继续保留：真实模型/API、浏览器/WebKit、真机和学生试用未执行。QA 窗口已释放给 01。

## 03 recheck（2026-10-05）

CRLF 修复已独立复验：确认旧模板指纹比较仅规范化换行后计算哈希，正文差异仍受保护；Persona 全量测试 `17 passed`，OpenSpec strict 和 `git diff --check` 通过。详见 [qa-r2.md](qa-r2.md)。`quality_approved=false` 保持不变，QA 窗口再次释放给 01。
