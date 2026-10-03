## Purpose

让中文会话经过统一语言选择链路得到完整、可读的内部提示，同时在英文会话中保持现有英文提示和技术字段语义不变。

## ADDED Requirements

### Requirement: Internal prompts follow the selected language

系统 SHALL 对所有能力提示资产和动态系统提示按会话语言选择中文或英文外围文案。中文语言及其兼容别名 MUST 使用简体中文，英文语言 MUST 使用英文；缺少专用资产时仍 SHALL 使用现有安全回退链路。

#### Scenario: Chinese capability prompt

- **WHEN** 中文会话加载任一能力的提示资产或动态系统块
- **THEN** 外围说明、阶段指令和角色文案为简体中文，且提示仍包含该能力所需的结构和约束

#### Scenario: English regression

- **WHEN** 英文会话加载相同能力
- **THEN** 外围说明保持英文，现有英文提示语义不因中文本地化而改变

#### Scenario: Technical and user values remain intact

- **WHEN** 动态提示插入用户文本、标题、路径、代码、公式、协议字段、工具参数或模型标识
- **THEN** 这些值按原文保留，仅包围它们的说明文字随语言切换

### Requirement: Prompt localization is observable without network calls

系统 SHALL 能通过单元测试验证代表性能力提示在中文和英文之间的选择、回退和动态值保留；验证 MUST 不依赖真实模型、在线 API、付费服务或主环境数据。

#### Scenario: Representative prompt test

- **WHEN** 测试构造中文和英文的阅读、观看或课程上下文并生成系统提示
- **THEN** 测试可以分别断言本地化外围文案及未翻译的动态值

