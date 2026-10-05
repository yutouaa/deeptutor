## Purpose

确保聊天页面在流式回合期间经历路由离开、缓存重挂载或连接短暂断开后，仍能从本地 durable cursor 接续同一个 turn，并把缺失尾部完整收敛到 DONE。

## ADDED Requirements

### Requirement: Live cached sessions resume from their local cursor

当页面重新进入已缓存且仍在 `streaming` 或 `running` 的会话时，系统 SHALL 优先使用本地 `activeTurnId` 与 `lastSeq` 恢复该 turn；恢复请求的游标 SHALL 等于本地已接收的最后序号，不得从序号 0 重放已有事件。

#### Scenario: A disconnected cached stream resumes after route return

- **WHEN** 缓存会话包含 `activeTurnId=turn-1`、`lastSeq=42`，状态为 `streaming`，且其 runner 已断开
- **THEN** 页面返回 SHALL 保留缓存 transcript，并让 runner 以 `turn-1` 和序号 42 发起带游标的 `resume_from` 或等价恢复订阅

#### Scenario: A running cached turn resumes without replacing local text

- **WHEN** 缓存会话状态为 `running`，包含 active turn id 和已有部分回答，页面执行 revalidate
- **THEN** 系统 SHALL 恢复连接但 SHALL NOT 用服务端 snapshot 覆盖本地正在接收的 transcript

### Requirement: Sessions without a local turn id use cold recovery

当本地会话处于 live 状态但没有可用 `activeTurnId` 时，系统 SHALL 继续读取服务端 `active_turns`，并从服务端提供的 turn id 及其协议起始游标建立恢复订阅。

#### Scenario: A live cache without a turn id falls back to the server

- **WHEN** 缓存会话标记为 `running` 但 `activeTurnId` 为空
- **THEN** revalidate SHALL 允许服务端 snapshot 和 `active_turns` 恢复路径继续执行，而不是永久停在本地 gate

### Requirement: Resume is idempotent and settles the visible stream

恢复 SHALL 复用现有 transport 的序号去重、缺口重放和 terminal DONE 处理；正常在线重挂载不得重复已接收事件或产生 gap，后台尾部到达 DONE 后会话 SHALL 变为非流式并保留完整 transcript。

#### Scenario: Online remount does not duplicate events

- **WHEN** 本地 runner 仍连接且已消费到序号 42，页面正常重挂载同一缓存会话
- **THEN** 系统 SHALL 保持现有连接游标，不发送从 0 开始的重复订阅，且每个事件在 transcript 中只出现一次

#### Scenario: Replayed tail ends the stream

- **WHEN** 恢复后依次收到缺失的 content 尾部和带 completed 状态的 DONE
- **THEN** transcript SHALL 包含尾部内容，会话 SHALL 设置 `isStreaming=false` 并清除已完成 turn 的 active id
