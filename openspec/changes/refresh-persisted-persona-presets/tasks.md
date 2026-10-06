## 1. 安全迁移实现

- [x] 1.1 在 Persona 服务中加入三个旧官方模板指纹，并在种子流程中仅刷新精确匹配的文件；运行幂等和用户编辑保护测试
- [x] 1.2 运行 Persona 全量测试、OpenSpec strict 和 `git diff --check`，确认不触碰其他业务文件

## 2. 独立验收

- [x] 2.1 将迁移证据和未验证边界写入 `implementation.md`、`handoff-r1.md`，释放源码窗口给 03
- [x] 2.2 03 独立复验旧副本刷新、用户内容保护和离线测试；真实模型/API/浏览器/真机保持未验（qa-r1、qa-r2：Persona 17 passed）
