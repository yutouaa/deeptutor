# FCL 环境交接（06 / r3）

日期：2026-10-03。r3 使用当前工作树重新创建，旧 `environment-06` 与旧服务保留，不能再把旧 after BUILD_ID 作为当前源码证据。

## after-r3 源码与构建

- 源副本：`C:/Users/yuqingxiang/Desktop/deeptutor-fcl-after-r3-20261003/source`。
- 来源：当前工作树（含 02 r3 实现）；排除 `.git`、`.codegraph`、主 `data`、`.venv`、`.env`、`.next`。
- 全源 hash：`source-hashes-r3.json`，4159 个文件，聚合 SHA-256 `14ee8d760c5af37a4602a9bc6a8f845a7a52e6fcd0535a037ad331dee6f1220a`。
- 旧 after 聚合 hash `4031a1b7db2958f8f2519e9f33559ac51af8bf9c67d25be347dddae036e6956` 已明确废弃，不用于 r3 签收。
- 复用旧 after 的 `web/node_modules`；`package-lock.json` SHA 与主工作树一致，未改 lockfile。
- Next `16.2.3` 构建成功：`BUILD_ID=guytQ-yMRxqVei6pPe4eK`，日志为 `after-r3-build.log`。

构建命令：

```powershell
$env:NEXT_TELEMETRY_DISABLED='1'
$env:NEXT_PUBLIC_API_BASE='http://127.0.0.1:18293'
$env:NEXT_PUBLIC_AUTH_ENABLED='false'
rtk npm run build
```

## r3 隔离服务

- API：`http://127.0.0.1:18293`，真实 `deeptutor.api.main:app`，`/`、`/health/live`、`/api/settings/ui` 均 200。
- Web：`http://127.0.0.1:18303`，使用 `.next/standalone/server.js`，`/` 和 `/settings` 均 200。
- API PID 文件：`api-r3.pid`；当前 wrapper/server 为 `48928/18992`。
- Web PID 文件：`frontend-r3.pid`；当前 PID 为 `43300`。
- 旧服务 `18291/18301` 未停止，直到 03 确认切换。

启动命令（当前服务已执行）：

```powershell
$env:DEEPTUTOR_HOME='C:/Users/yuqingxiang/Desktop/deeptutor-fcl-after-r3-20261003/runtime/zh'
$env:PYTHONPATH='C:/Users/yuqingxiang/Desktop/deeptutor-fcl-after-r3-20261003/source'
rtk C:/Users/yuqingxiang/Desktop/deeptutor-fcl-after-20261003/pyenv/Scripts/python.exe -m uvicorn deeptutor.api.main:app --host 127.0.0.1 --port 18293
HOSTNAME=127.0.0.1 PORT=18303 node .next/standalone/server.js
```

## Python app 验证

沿用已安装隔离 pyenv，但通过 `PYTHONPATH` 强制导入 r3 源目录。`api-import-smoke-r3.log` 记录 zh/en 两次真实 app 导入；`deeptutor.api.main` 当前源文件 SHA-256 为 `ac260e1ee81d3861a4dc08726c6f574d5cf05069b9e963ee61254ccbb191bacd`，TestClient 路由共 59 个，`/` 与 `/health/live` 均 200。

## 停止

完成 r3 验收后，仅停止本轮 PID：

```powershell
Stop-Process -Id 43300 -Force
Stop-Process -Id 48928,18992 -Force
```

`quality_approved=false`。本轮未调用模型或外部 API，未运行正式浏览器质量集。完整结构化记录见 `environment-manifest-r3.json`。

## r3 Web proxy 修复（环境变量）

03 复验确认旧 r3 Web 未设置 `DEEPTUTOR_API_BASE_URL`，导致 `/api/*` 回退到 8001。未改源码、未重建 after；停止旧 r3 Web PID `43300` 后，用相同 BUILD_ID `guytQ-yMRxqVei6pPe4eK` 重启。

启动环境：

```powershell
$env:HOSTNAME='127.0.0.1'
$env:PORT='18303'
$env:DEEPTUTOR_HOME='C:/Users/yuqingxiang/Desktop/deeptutor-fcl-after-r3-20261003/runtime/zh'
$env:DEEPTUTOR_API_BASE_URL='http://127.0.0.1:18293'
node .next/standalone/server.js
```

新 PID 为 `36512`。`/`、`/settings` 和经 Web proxy 的 `/api/settings/ui` 均返回 200，后者返回 `language=zh`；API 日志还记录了 03 浏览器批次的 21 个 GET 全部 200。结构化证据见 `frontend-r3-proxyfix.json`。

03 完成后停止：

```powershell
Stop-Process -Id 36512 -Force
```


## 旧隔离服务释放（r5 后）

03 r5 完成后，核对命令行确认以下 PID 均属于本任务副本，再停止：
`19016`（旧 after Web standalone）、`39408/45840`（旧 after API Uvicorn wrapper/server）。停止后 `18291`、`18301` 均无监听，相关 PID 不再存在。用户其他服务未停止。
