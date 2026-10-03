# FCL-03 清理记录

- 清理日期：2026-10-03（Asia/Tokyo）
- 清理范围：仅 `openspec/qa/full-chinese-localization/`，以及仓库根目录未被 Git 跟踪、已确认由 CodeGraph 生成的 `.codegraph/`。
- 未执行 `git clean`、`reset`、`checkout`、提交或推送；业务源代码、测试源码和其他阶段记录未改动。

## 清理前

`openspec/qa/full-chinese-localization/` 共 176 个文件、7,235,492 字节：47 个 PNG 截图、67 个 LOG 日志、33 个 JSON、4 个 JSONL、10 个 Python 脚本、3 个 MJS 脚本、1 个 CJS 脚本、5 个 PID、1 个临时 TXT，以及 5 个 Markdown 文件。

`.codegraph/` 未被 Git 跟踪，确认内容为 CodeGraph 数据库、WAL/SHM、daemon/writer 日志和 PID，共 7 个文件、194,437,066 字节；目录内没有嵌套 Git 仓库。删除前停止了占用数据库的 CodeGraph 进程，随后移除该生成目录。

## 已删除

- `openspec/qa/full-chinese-localization/` 下全部 PNG 截图、LOG/JSON/JSONL 运行记录、临时 Python/MJS/CJS 脚本、PID 文件和 `baseline.txt`。
- 已被后续批次取代的 `qa-r2.md`、`qa-report.md`。
- 空的 `browser/`、`runtime-*` 等中间证据目录。
- 根目录生成的 `.codegraph/` 数据库及其辅助文件。

## 保留

- 最新人工 QA 记录：`openspec/qa/full-chinese-localization/qa-r5.md`
- 环境交接说明：`openspec/qa/full-chinese-localization/environment-06/README.md`、`openspec/qa/full-chinese-localization/environment-06-r3/README.md`
- `openspec/changes/full-chinese-localization/` 下的 proposal、design、spec、tasks 和 handoff 文档全部保留。

清理后 QA 批次目录只保留上述 3 份 Markdown 记录；未复制截图、日志或运行数据。跨浏览器、在线 permit、真实质量/参数等门禁仍按最新 handoff 和 QA 报告执行，清理不改变验收结论。
