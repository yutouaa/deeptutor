# `/chat` 流式路由返回恢复开发交接（r1）

## 根因

`ChatWorkspace` 返回会话时先显示缓存，再以 `revalidate` 调用 `loadSession`。原实现遇到本地 `isStreaming` 或 `status === "running"` 就直接返回，既没有用本地 `activeTurnId + lastSeq` 重新连接 runner，也没有让断线 transport 的 `resume_from` 触发，因此界面会停在半流式状态。另一个 reducer gate 会无条件丢弃 running snapshot，导致本地没有 turn id 时也无法进入服务端 `active_turns` 冷恢复。

## 修改范围

- `web/features/chat/ChatStateAdapter.tsx`
  - revalidate gate 前调用纯函数取得本地 live turn cursor。
  - 有 cursor 时保留本地 transcript，设置 runner 的单调 `activeTurnId/lastSeq`；断线 runner 由现有 `TurnRuntimeClient` 在连接打开时发送一次带游标 `resume_from`，已连接 runner 不额外 subscribe。
  - reducer 只在本地已有 active turn id 时保护 live snapshot；没有 turn id 时继续服务端 snapshot 与 `active_turns` 冷恢复。
- `web/lib/chat-stream-resume.ts`
  - 新增无副作用 cursor 选择函数：清理 turn id、规范化非负整数序号，无 turn id 或非 live 状态返回 `null`。
- `web/tests/chat-stream-resume-route.spec.ts`
  - Vitest focused regression：缓存 streaming cursor、无 turn id 冷恢复、revalidate gate 前恢复及在线重挂载不发第二个 subscribe。
- `web/tests/turn-runtime-client.test.ts`
  - Node focused regression：带缓存序号的 `resume_from` 收到缺失 content 尾部和 DONE 后事件顺序完整。

## 验证

- `npm run test:unit -- tests/chat-stream-resume-route.spec.ts`：1 file，3 tests passed。
- `npx tsx --test tests/turn-runtime-client.test.ts`：14 tests passed。
- `npm run typecheck`：通过。
- `openspec validate chat-stream-resume-after-route-leave --type change --strict --no-interactive`：通过。
- `git diff --check`：通过。

## 未验证边界

本窗口未调用真实模型、API 或付费服务，未生成截图、日志、JSON、临时证据，也未修改后端 durable turn、WebSocket 协议、依赖锁文件或 `.env`。真实浏览器路由离开/返回、真实 API replay、真实模型尾部和真机行为仍留给 03 或后续授权验收。

开发代码、OpenSpec 文档和测试已写入当前工作树，提交/上游合并由 04 负责；开发窗口已释放。
