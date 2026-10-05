## Context

`ChatWorkspace` 先显示缓存会话，再调用 `loadSession(..., { revalidate: true })`。当前 `loadSession` 和 reducer 都把本地 `streaming/running` 当作“无需任何刷新”的终点，导致 runner 已断开或 adapter 重新挂载时没有机会重新设置 cursor 并连接。现有 `TurnRuntimeClient` 已在连接打开时从 `setResumeCursor` 发送 `resume_from`，并负责序号去重、缺口重放与 DONE；本变更只修复 adapter 的恢复入口。

## Goals / Non-Goals

**Goals:**

- 在 revalidate gate 前识别本地 live turn cursor，并确保 runner 使用该 cursor 连接。
- 有本地 turn id 时保护当前 transcript；无本地 turn id 时保留服务端 `active_turns` 冷恢复。
- 用纯函数和 transport focused tests 覆盖 cursor 选择、断线重连、重复事件和 DONE 收尾。

**Non-Goals:**

- 不改变 WebSocket 命令协议、后端 durable turn、服务端 active turn 查询或消息持久化。
- 不引入新的重放接口，不调用真实 API/模型，不调整无关 UI。

## Decisions

1. **在 gate 前恢复 runner，避免重复命令。** 对有本地 turn id 的 live session，先通过现有 runner 设置 `activeTurnId + lastSeq`；runner 未连接时让现有 transport 的连接打开流程发送一次 `resume_from`，runner 已连接时不额外发送 subscribe，避免在线重挂载重复事件。

2. **只对有 cursor 的本地 live session 短路 snapshot。** 有 active id 时保留本地 transcript并返回；没有 active id 时不短路，让服务端 snapshot 和 `active_turns` 分支完成冷恢复。这样同时满足保护正在接收的文本和无 cursor 时的可恢复性。

3. **将 cursor 选择提取为无副作用纯函数。** 纯函数只接受 live 状态、turn id 和 last sequence，返回规范化的 `{ turnId, afterSeq }` 或 `null`。它不访问 React state、不发送网络请求，便于测试边界值和避免把序号回退为 0。

4. **复用现有 terminal 收尾。** 不改 `STREAM_EVENT`/`STREAM_END` reducer 或 `TurnRuntimeClient` 的去重逻辑；新增测试直接验证缺失尾部与 DONE 经过既有 transport 后的事件顺序和终态。

## Risks / Trade-offs

- [Risk] 本地 active id 可能已经在服务端终止 → [Mitigation] transport 的现有 protocol/replay error 路径继续把终态送入 reducer；不伪造成功状态。
- [Risk] revalidate 与 runner 自己的自动 reconnect 同时发生 → [Mitigation] 只设置单调 cursor；已连接 runner 不再发送额外 subscribe，断线连接由 transport 单次 `resume_from` 处理。
- [Risk] 本地没有 turn id 时 snapshot 可能替换未完成的临时文本 → [Mitigation] 该路径仅用于无法定位 durable turn 的冷恢复，服务端 `active_turns` 是唯一可恢复来源；相关分支保留现有协议行为。
