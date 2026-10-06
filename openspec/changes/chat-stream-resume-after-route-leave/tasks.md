## 1. OpenSpec 与恢复设计

- [x] 1.1 建立中文 proposal、spec、design，记录本地 cursor 恢复、冷恢复和幂等边界
- [x] 1.2 实现 revalidate gate 前的本地 live-turn 恢复，并保持无 turn id 的服务端冷恢复

## 2. 回归验证

- [x] 2.1 增加 cached streaming/running、断线 cursor、正常在线重挂载和 DONE 尾部测试
- [x] 2.2 运行 focused Vitest/Node tests、OpenSpec strict 与 `git diff --check`，写中文 handoff 并释放开发窗口
