# 开发技能（.claude/skills）

这里放的是**给开发时的 Claude 用的技能**：在这个仓库里开的每个 Claude Code 会话，会自动发现下面这几个
目录里的 `SKILL.md`，按各自的 `description` 决定用不用。它们和产品里学生能用的技能
（`deeptutor/skills/builtin/`、`eduhub/`）是两回事，互不相干，不要混。

本文件不是技能，只记来源、许可和使用上的注意点。

## 装了什么

| 目录 | 来源（提交） | 许可 | 用途 |
| --- | --- | --- | --- |
| `webapp-testing/` | [anthropics/skills](https://github.com/anthropics/skills) `c82f95b` | Apache-2.0（目录内 `LICENSE.txt`） | 用 Playwright 驱动本地网页：截图、读控制台、点流程。带 `scripts/with_server.py`（先起服务再跑脚本） |
| `skill-creator/` | 同上 | Apache-2.0（目录内 `LICENSE.txt`） | 写、改、评测一个技能；带评测脚本和结果查看器 |
| `frontend-design/` | 同上 | Apache-2.0（目录内 `LICENSE.txt`） | 做新界面时的设计方法：配色、字体、版式、文案 |
| `vercel-react-best-practices/` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) `18e8440` 的 `skills/react-best-practices` | MIT（上游 README 和 SKILL.md 写明；上游没有 LICENSE 文件，也就没有版权行可抄） | 70 条 React / Next.js 性能规则，按影响大小排序 |
| `web-design-guidelines/` | 同一仓库的 `skills/web-design-guidelines`，规则取自 [vercel-labs/web-interface-guidelines](https://github.com/vercel-labs/web-interface-guidelines) `434b7f9` | 上游仓库为 MIT，规则文件本身没单独标许可 | 审界面代码：无障碍、焦点、表单、动效、深色模式等 100 多条，输出 `文件:行号` 清单 |

目录里的文件和上游**逐字节相同**，没有改过一个字。`vercel-react-best-practices` 只是目录名从
`react-best-practices` 改成了和 SKILL.md 里 `name` 一致。想核对：重新克隆上游，对同名目录做 `diff -r`。
`web-design-guidelines/references/command.md` 的 SHA-256 是
`d246b026f4f29b5823a9cc857f9edf3d2507002e055e32040cadeaf3b38e0234`，和 SKILL.md 里写的一致；
这个技能不会联网取规则。

审过的东西：每个 `SKILL.md`、全部脚本（`with_server.py`、示例、`skill-creator/scripts/`、`eval-viewer/`）。
没有发现往外传数据、读环境密钥或改系统的代码；下面「注意点」里列的是会起进程、开端口、联网的地方。

## 注意点

- **webapp-testing**：`with_server.py` 把服务的输出接到管道却不读，日志多的服务（比如 `next dev`）
  跑久了会把管道写满而卡住。要么自己先把服务起好、日志重定向到文件，再单独跑 Playwright 脚本；
  要么只拿它起日志少的服务。云端沙箱已经预装 Chromium 和 Playwright，不要再 `playwright install`。
  `examples/` 里有写到 `/mnt/user-data/outputs/` 的路径，照抄前改成自己的目录。
- **skill-creator**：
  - `scripts/run_eval.py`、`improve_description.py`、`run_loop.py` 会起 `claude -p` 子进程，
    消耗额度，评测要跑很多轮；只在确实要优化某个技能的触发描述时才用。
  - `eval-viewer/generate_review.py` 会在本机起一个 HTTP 服务，并且**先杀掉占着那个端口的进程**
    （`_kill_port`）；云端沙箱无显示器时加 `--static <输出文件>`。查看器页面会从 Google Fonts 和
    `cdn.sheetjs.com` 加载字体和脚本。
  - 想给**产品**加学生可用的技能，不是用它：产品的技能格式和安装方式见 `docs/pages/*/docs/customize/skills.md`。
- **frontend-design**：这个技能要求「有辨识度、敢冒险」。学生端和管理后台已经有成型的风格，
  改现有页面时沿用现有的组件和样式变量；它更适合做**全新的页面**，或者 yu 明说要重新设计的时候。
- **vercel-react-best-practices**：规则面向 React 19 / Next.js，`server-*` 一类只适用于服务端组件和
  Server Actions；这个仓库的网页大多是客户端页面，按需取用，不要为套规则去大改已经稳定的页面。
  它和仓库自己的 eslint 规则（比如 `react-hooks/set-state-in-effect`）冲突时，以 `npm run lint` 为准。
- **web-design-guidelines**：规则是按英文界面写的（`…` 代替 `...`、弯引号、标题用 Title Case、
  「用 `&` 代替 and」）。这个项目的文案走 i18n 语言包，中文界面不适用这几条文案规则，
  其余（无障碍、焦点、表单、动效、触控、深色模式）照用。

## 没装的，以及为什么

- Anthropic 的 `docx`、`pdf`、`pptx`、`xlsx`：不是开发用的；产品里已经有同名的内置技能。
  （这一版它们的许可也是 Apache-2.0，不是只给看源码的那种。）
- Anthropic 的其余几个（`algorithmic-art`、`canvas-design`、`theme-factory`、`brand-guidelines`、
  `slack-gif-creator`、`internal-comms`、`doc-coauthoring`、`mcp-builder`、`web-artifacts-builder`、
  `claude-api`、`academy-guide`、`discernment-nudge`）：和这个项目的开发无关。
- Vercel 的 `deploy-to-vercel`、`vercel-cli-with-tokens`、`vercel-optimize`：项目用 Docker 自己部署，不在 Vercel 上。
- Vercel 的 `composition-patterns`、`react-native-skills`、`react-view-transitions`、`writing-guidelines`：
  没要求；`composition-patterns`（组件组合方式）以后想要可以加。

## 更新

重新克隆两个上游，把对应目录覆盖进来（Vercel 那个仍改名为 `vercel-react-best-practices`），
更新上表里的提交号，PR 里写清楚上游改了什么。上游的 `.zip` 打包文件不要带进来。
