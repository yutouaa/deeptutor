## Purpose

保证官方 DeepTutor 更新经共同 Git 历史进入本地产品分支，保持官方来源和用户二开提交可追溯，并验证已有中文、图片、聊天和身份权限契约，不将本地合并误认为线上部署。

## ADDED Requirements

### Requirement: 官方与产品历史均被保留

集成结果 MUST 同时包含合并前 develop 与指定官方版本的全部提交历史，main SHALL 只包含官方历史。

#### Scenario: 合并 v1.6.14
- **WHEN** 官方目标为 6cf793bd，原产品版本为 70b7f046
- **THEN** 两个提交均为新 develop 的祖先，main 等于官方目标且工作区干净

### Requirement: 二开契约在同步后继续有效

集成结果 MUST 保留中文提示与现有中文键、聊天续流恢复、LightRAG 视觉来源、Persona 刷新、admin/user 双角色和唯一管理员保护。

#### Scenario: 验证重点接入点
- **WHEN** 对合并后的代码执行针对上述功能的离线回归、前端契约、类型、本地化检查和构建
- **THEN** 不产生由合并引入的回归，既有环境失败及未运行项目被明确记录

### Requirement: 授权边界与证据可查

同步 SHALL 只更新本地 main 和 develop，MUST 留存官方版本、合并提交、冲突处理与测试结果；不调用真实模型，不推送、不更新 production、不部署。

#### Scenario: 完成同步交付
- **WHEN** 验证通过并完成中文本地提交
- **THEN** 用户获得明确 SHA 和验收入口，运行数据与秘密不进入提交
