## 1. Baseline inventory and coverage matrix

- [x] 1.1 Run the Web locale parity/audit, inspect CLI/API/capability status sources, and record every translatable user-visible English category with file paths in `design.md`'s coverage matrix; verify the inventory is reproducible from the documented commands.
- [x] 1.2 Finalize the technical-word exclusion list and add an explicit reason for every allowed English literal; verify no product label is silently classified as technical.

## 2. Web locale and direct UI copy

- [x] 2.1 Translate remaining user-facing `zh` catalog values (language labels, product labels, prompts, units and status copy) while preserving English values and interpolation placeholders; verify `npm run i18n:parity` passes.
- [x] 2.2 Replace translatable direct JSX/attribute literals reported by the audit with existing `t()` keys, keeping URLs, examples, file names, model ids, units and layer identifiers that are listed as technical or input values; verify the audit reports only documented exclusions.
- [x] 2.3 Add or update focused Web tests for Chinese language labels, settings/usage copy, error/toast copy and representative capability labels; verify the relevant Vitest/node tests pass in the existing Web test runner.

## 3. Backend API and capability messages

- [x] 3.1 Extend the existing backend i18n message table with fixed API validation, not-found, permission, provider and operation messages discovered in the matrix, including placeholders and Chinese translations; verify message-key and placeholder parity with a unit test.
- [x] 3.2 Route fixed user-facing API error details through the existing language resolver without changing status codes, error codes, response fields or diagnostic payloads; verify affected router tests assert Chinese and English behavior separately.
- [x] 3.3 Audit capability stage/status defaults and add missing `zh` status entries in the existing prompt locale files; verify Chinese fixtures never fall back for the covered status keys and English fixtures remain unchanged.

## 4. CLI localization

- [x] 4.1 Reuse the existing banner/settings language resolution for Typer help, prompts, progress, success, failure and cancellation messages in the primary CLI commands; verify a Chinese CLI smoke run contains Chinese UI copy while command/option syntax and technical output remain stable, including every registered subcommand and its argument/option help.
- [x] 4.2 Localize provider, knowledge-base, partner, session, notebook, memory, skill and doctor command feedback identified by the matrix; verify each changed command has a focused test or captured deterministic output assertion, including command docstrings and Typer help text.
- [x] 4.3 [FCL-03-CLI-001] Inventory all supported Typer groups, subcommands, docstrings and Argument/Option help; route their display copy through the existing language resolver so zh help is natural Chinese, en help remains English, and command names, option syntax, model names, paths and exception text remain verbatim. Add a deterministic all-command help smoke test that remains valid after repeated language rendering.
- [x] 4.4 [FCL-03-CLI-002] Restore an English baseline for the `skill`/`skills` login/logout/update callback docstrings and parameter help that currently contain Chinese source copy; verify the eight English help entries contain no Chinese while the eight Chinese entries remain localized and technical tokens are unchanged.
- [x] 4.5 [FCL-03-CLI-003] Make Typer help rendering reversible within one interpreter by snapshotting immutable source text and rebuilding display values for each requested language; verify a same-process zh→en render has no stale Chinese and a fresh English process remains English.
- [x] 4.6 Re-run the complete isolated CLI, i18n and capability verification after FCL-03-CLI-002/003, plus `py_compile`, `git diff --check` and OpenSpec strict validation; record evidence in a new handoff without changing the QA report.

## 5. Static guardrails and integration verification

- [x] 5.1 Extend the existing i18n audit with a small, reviewed technical allowlist and a Chinese-mode regression check that fails on new unexplained English UI literals or missing `zh` keys; verify the check fails on a synthetic regression and passes on the repository baseline.
- [x] 5.2 Run Web `npm run i18n:parity`, `npm run i18n:audit`, typecheck and relevant unit/node tests; verify all pass and record exact commands/results in the handoff.
- [x] 5.3 Run the relevant Python locale/API/capability tests and CLI smoke checks without real model or paid API calls; verify failures are classified as code, environment, or intentionally excluded technical text.
- [x] 5.4 Re-run the coverage matrix scan and produce a Chinese handoff listing modified files, translated areas, explicit exclusions, test evidence and any unresolved blockers; verify no `.env`, lockfile, build artifact or CodeGraph database was changed.
