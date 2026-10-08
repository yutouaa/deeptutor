## Why

用户已授权检查并合并官方更新。当前官方基线为 v1.6.13（f07029cf），Git 远端已发布 v1.6.14（6cf793bd），包含 96 个新提交，需要通过共同历史纳入产品分支并保留汉化与既有修复。

## What Changes

- 将 main 以快进方式更新到官方 v1.6.14。
- 从 develop 创建 sync/upstream-v1.6.14 集成分支，通过 merge 引入 main。
- 按键和业务语义处理冲突，保留中文提示、聊天续流、LightRAG 图片、Persona 刷新及 admin/user 两角色与唯一管理员约束。
- 验证通过后快进 develop，记录来源、测试与限制，不推送或部署。

## Capabilities

### New Capabilities

- `upstream-product-integration`：官方更新沿 Git 历史进入产品分支，验证二开契约及可追溯性。

### Modified Capabilities

无额外产品需求变更；官方功能以 v1.6.14 发布记录为准。

## Impact

官方更新涉及文档解析及图像溯源、插件平台、学习日志、提供商及前后端契约。具体受影响范围以 f07029cf..6cf793bd 的 Git 差异为准。运行数据、密钥、production 与 origin 引用不在写入范围。
