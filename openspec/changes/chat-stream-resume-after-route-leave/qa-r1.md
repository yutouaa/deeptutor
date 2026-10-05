# 03 独立 QA 验收：chat-stream-resume-after-route-leave（r1）

日期：2026-10-03

## 范围与源状态

- 验收对象为冻结工作树，HEAD：`a7c2b18773dafc8b4e0a8391d8c6162cfc556da4`。
- 本变更 diff 仅涉及 `ChatStateAdapter.tsx`、`chat-stream-resume.ts`、对应 focused tests 和 OpenSpec 文件；QA 未修改业务源码、测试源码、依赖或环境文件。
- 已读取 AGENTS、README、proposal、design、spec、tasks、handoff-r1。

## 执行结果

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 路由返回 focused test | 通过 | `npm run test:unit -- tests/chat-stream-resume-route.spec.ts`：1 file / 3 tests passed。 |
| TurnRuntimeClient transport test | 通过 | `npx tsx --test tests/turn-runtime-client.test.ts`：14 passed；覆盖跨 worker resume、缺失尾部 + DONE、重复/乱序、gap reconciliation、单调 cursor。 |
| 相关 chat streaming/recovery suite | 通过 | `chat-streaming-status.spec.tsx` 与 `chat-failed-submission-recovery.spec.tsx`：2 files / 33 passed。 |
| Web typecheck | 通过 | `npm run typecheck` exit 0。 |
| OpenSpec strict | 通过 | `openspec validate chat-stream-resume-after-route-leave --type change --strict --no-interactive` valid。 |
| Diff 检查 | 通过 | `git diff --check` exit 0；仅有 Windows LF/CRLF 提示。 |

## 独立静态核验

- `cachedChatTurnCursor()` 会清理 turn id、只接受 `streaming`/`running` 状态，并将 `lastSeq` 规范化为非负整数；缺少 turn id 返回 `null`，不会伪造本地恢复游标。
- `loadSession(..., { revalidate: true })` 在 snapshot gate 前读取本地 cursor，调用 `setResumeState(turnId, afterSeq)`；runner 断开时才调用 `connect()`，已连接 runner 不发送第二个 subscribe，保留现有 transcript。
- reducer 的 revalidate gate 只保护已有 `activeTurnId` 的本地 live turn；没有本地 turn id 时允许服务端 snapshot/`active_turns` 冷恢复，并按现有协议从服务端游标建立订阅。
- `TurnRuntimeClient` 现有序号去重、缺口重放、DONE 收尾和 stale cursor 防回退均由 14 项 Node 测试覆盖；恢复尾部后事件顺序完整，终态由既有 terminal reducer 负责。

## 缺陷与边界

- 本轮未发现可复现的产品缺陷，QA 没有修改实现。
- 未执行真实浏览器路由离开/返回、真实 API replay、真实模型、在线或付费服务、真机或学生试用；未生成截图、日志、JSON 或临时证据。
- `quality_approved=false`。离线实现与 focused 回归通过不能替代真实浏览器和真实后端连接验收；上述在线边界保留给后续授权窗口。
