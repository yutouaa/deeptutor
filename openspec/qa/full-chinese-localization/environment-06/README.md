# FCL 环境交接（06）

日期：2026-10-03（Asia/Tokyo）。本目录是本轮唯一环境交接写入位置。

## 隔离副本与源码证据

- before：`C:/Users/yuqingxiang/Desktop/deeptutor-fcl-before-20261003/source`，由官方 HEAD `ef2d9e5c3c99fd073742c5aadc2bb9584b1e503b` 的只读 `git archive` 展开。
- after：`C:/Users/yuqingxiang/Desktop/deeptutor-fcl-after-20261003/source`，由当前工作树复制，包含本轮冻结实现和必要未跟踪文件。
- 两份副本都排除了 `.git`、`.codegraph`、主 `data`、`.venv`、`web/node_modules`、`.next` 缓存和 `.env` 文件。
- 完整文件 SHA-256/字节清单：`source-hashes.json`。before 3517 个文件，聚合 SHA `d5fee816d37b3fa6904569ade093ae6dadec31b23b60fc3fe1f18f8ec82c3a54`；after 4104 个文件，聚合 SHA `4031a1b7dbb2958f8f2519e9f33559ac51af8bf9c67d25be347dddae036e6956`。

## Web 依赖与构建

两份副本各自在自己的 `web` 目录执行：

```powershell
rtk npm ci --ignore-scripts --no-audit --no-fund
```

使用现有 lockfile，`web/package.json`、`web/package-lock.json`、`pyproject.toml` 的 before/after SHA 一致，见 `environment-manifest.json`。

构建环境分别设置隔离 API 基址后执行：

```powershell
$env:NEXT_TELEMETRY_DISABLED='1'
$env:NEXT_PUBLIC_API_BASE='http://127.0.0.1:18281'  # before
$env:NEXT_PUBLIC_AUTH_ENABLED='false'
rtk npm run build
```

after 使用 `http://127.0.0.1:18291`。两次 Next `16.2.3` 构建成功：

- before `BUILD_ID=Bx_XSVx_ICqPvkHj9_0NU`，前端候选端口 `18282`。
- after `BUILD_ID=8ITlTqMdSxhhwGgvfxqdV`，前端端口 `18301`，API 端口 `18291`。
- 日志：`before-build.log`、`after-build.log`。
- 当前构建可使用 `.next/standalone/server.js`；`next start` 会提示 standalone 警告，因此没有继续使用 `next start`。

## 隔离 Python API 环境

after 使用独立 Python `3.13.7` venv：

```powershell
rtk py -3.13 -m venv C:/Users/yuqingxiang/Desktop/deeptutor-fcl-after-20261003/pyenv
rtk C:/Users/yuqingxiang/Desktop/deeptutor-fcl-after-20261003/pyenv/Scripts/python.exe -m pip install -e . --disable-pip-version-check
```

实际导入版本见 `python-import-versions.json`：FastAPI `0.142.2`、jsonschema `4.26.0`、Pydantic `2.13.5`、Uvicorn `0.54.0`。`api_import_smoke.py` 直接导入真实 `deeptutor.api.main:app`，共 59 routes；TestClient 对 `/` 和 `/health/live` 均返回 200，见 `api-import-smoke.log`。

## 当前本地服务（供 03 Chrome 验收）

已启动且只绑定 loopback：

- API：`http://127.0.0.1:18291`，runtime 为 after 的 `runtime/zh`；`/health/live` 和 `/api/settings/ui` 已验证 200，后者返回 `language=zh`。PID 见 `api-server.pid`，日志见 `api-server.stdout.log`。
- after Web：`http://127.0.0.1:18301`，使用 `.next/standalone/server.js`，`/` 和 `/settings` 已验证 200。PID 见 `frontend-after.pid`，日志见 `frontend-after.stdout.log`。
- 未启动 before 服务；before 可按 manifest 中的 18282/18281 端口启动。
- API 启动时记录“没有激活的 LLM 模型”，未发送模型请求；本轮未访问外部 API、付费服务或主账号。

当前停止命令（只针对本轮 PID，不要按端口停止其他服务）：

```powershell
Stop-Process -Id 19016 -Force                 # after standalone Web
Stop-Process -Id 39408,45840 -Force           # uvicorn wrapper/server
```

## zh/en 切换

无凭据 settings 已写入：

- `C:/Users/yuqingxiang/Desktop/deeptutor-fcl-after-20261003/runtime/zh/data/user/settings/interface.json`
- `C:/Users/yuqingxiang/Desktop/deeptutor-fcl-after-20261003/runtime/en/data/user/settings/interface.json`

切换方式：停止隔离 API，设置 `DEEPTUTOR_HOME` 指向另一个 runtime，再用同一 Uvicorn 命令重启；不要复制主 `data`、密钥或会话。

## 验收边界

`quality_approved=false`。本轮完成了 current-source before/after 构建、完整真实 API app 导入和 localhost smoke；未运行正式跨浏览器质量集，未调用真实模型/API，未签教学质量。
