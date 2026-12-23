# 任务

## 1. 后端

- [x] 1.1 `subscribe_turn`：回合有人在跑时隔 3 秒核对一次状态，租约没了立刻核对
- [x] 1.2 回合事件成批插入；落库间隔随写入耗时自动拉长（0.25 秒到 1 秒）
- [x] 1.3 `utils/read_cache.py`，用在账号表、模型目录、技能说明、插件发现上
- [x] 1.4 工作区目录建过一次后只检查还在不在；`DEEPTUTOR_HOME` 的解析结果记住
- [x] 1.5 测试：`tests/utils/test_read_cache.py`、`tests/multi_user/test_repeated_reads.py`、
      `tests/services/session/test_append_turn_events.py`、`tests/app/test_subscribe_turn_reads.py`、
      `tests/plugins/test_discovery_caches.py`，都进了 `student-guard.yml`

## 2. 网页

- [x] 2.1 `useOffscreenRows`：离屏幕远的回答不参与排版，靠近时放开并保持滚动位置
- [x] 2.2 侧栏和运行状态不再跟着每段字重画；没跑过的对话不挂动画画布
- [x] 2.3 中文文案包从 HTML 头部提前下载；静态文件用 brotli 发送
- [x] 2.4 离屏的行量高度时：滚动位置写绝对值，通知跟随逻辑，没量完时跳转不用平滑滚动（`lib/chat-row-shift.ts`）
- [x] 2.5 测试：`chat-offscreen-rows`、`chat-streaming-renders`、`catalog-preload`、`static-brotli`

## 3. 验收

- [x] 3.1 完整检查、浏览器端到端；改动前后轮流各跑 3 次对比速度
