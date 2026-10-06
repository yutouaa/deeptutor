## Why

当用户在 `/chat` 流式回答期间离开页面再返回，前端会先显示本地缓存，但 revalidate 在本地仍为 `streaming/running` 时提前返回，跳过了使用已有 `activeTurnId` 和 `lastSeq` 恢复订阅的动作。页面因此停在半流式状态，只有整页刷新才可能重新收到后台 turn 的尾部和 DONE。

## What Changes

- 在 revalidate 的 live-session gate 之前检查本地 turn 游标，并让已有 runner 按 `activeTurnId + lastSeq` 恢复连接。
- 本地有 turn id 时保留当前 transcript，不用服务端快照覆盖，也不以 `after_seq: 0` 重放已有事件。
- 本地没有 turn id 时继续使用服务端 `active_turns` 冷加载恢复。
- 保持现有 `TurnRuntimeClient` 的 `resume_from`、序号去重、缺口重放和 DONE 收尾语义；正常在线重挂载不重复订阅或事件。
- 增加缓存 live session、断线恢复、DONE 尾部和正常重挂载的 focused regression tests。

## Capabilities

### New Capabilities

- `chat-stream-resume`: 页面路由离开/返回期间，聊天流按本地 durable cursor 恢复并完成尾部收敛。

### Modified Capabilities

无。

## Impact

- 影响 `web/features/chat/ChatStateAdapter.tsx`，以及一个用于判断本地 live turn 游标的前端纯函数和相关 transport 测试。
- 不修改 WebSocket 协议、后端 durable turn、API、依赖、持久化数据或真实模型调用。
