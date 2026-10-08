## Context

见 proposal.md。当前 develop=70b7f046，main=f07029cf；两者与官方目标的共同祖先均为 f07029cf。官方目标 6cf793bd 比基线增加 96 个提交、576 个文件。已有其他隔离工作树不承担本轮写入。

## Goals / Non-Goals

目标：04 独占 Git/冲突写入，03 在源码冻结后独立回归，01 维护 OpenSpec。通过历史合并保留二开。

范围外：推送、production 更新、部署、真实模型调用、运行数据迁移或重索引。

## Decisions

1. main 使用 ff-only；集成分支从最新 develop 创建，通过 merge main 引入官方提交。拒绝 reset 覆盖或重新下载替换产品。
2. 中文 locale 按键合并，官方新增键保留，重叠值按中文产品语义确认。代码冲突同时保留官方新行为和二开边界，不机械选择 ours/theirs。
3. 隔离工作树检查合并；依赖复用现有 Python/Node 环境，定向测试涵盖二开与官方被修改接入点。使用真实离线检查，不以祖先检查代替功能回归。
4. 有实质兼容问题则停在集成分支修复和复验；通过后将 Desktop develop 快进至集成提交。

## Risks / Trade-offs

- 上游变更多 → 检查两侧重叠文件和实际冲突，回归身份、RAG、续流、本地化和契约。
- v1.6.14 将视频学习并入 Reading、移除旧 watching CLI/capability，供应商默认配置也变化 → 保留官方兼容迁移，仅记录部署注意，不改真实数据。
- Windows 路径/权限可能影响测试 → 记录原始失败并按官方纯基线对照，不能将未验证写成通过。

## Migration Plan

仅本地代码整合；未来发布需另行批准。回退使用旧 develop 提交 70b7f046 的历史引用或 revert 合并，不强制重置产品历史。
