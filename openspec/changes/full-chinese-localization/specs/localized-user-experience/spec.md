## Purpose

为中文用户提供覆盖 Web、CLI、API 和能力流程的一致简体中文产品提示，同时明确技术原文边界，避免中文默认模式因英文回退而产生混杂界面。

## ADDED Requirements

### Requirement: Chinese user-facing copy is localized

When the effective interface or response language is Chinese, DeepTutor SHALL render user-facing navigation, labels, empty states, loading/success/failure feedback, form validation, CLI help, API error details, and capability stage/status copy in natural Simplified Chinese.

#### Scenario: Web Chinese mode
- **WHEN** a user opens the Web application with interface language `zh`
- **THEN** visible product copy and user-action feedback use the `zh` locale or an existing localized status source, with no unexplained English UI literal

#### Scenario: CLI Chinese mode
- **WHEN** a user runs a supported CLI command with Chinese settings or an explicit Chinese language option
- **THEN** help text, prompts, progress, success, and failure feedback are rendered in Simplified Chinese while command names and option syntax remain unchanged

#### Scenario: CLI English mode and language isolation
- **WHEN** a supported CLI help entry runs with English settings, or the same Typer app is rendered first in Chinese and then in English
- **THEN** user-facing help is English in both cases, the eight `skill`/`skills` login/logout/update help entries contain no Chinese product copy, and command names, option syntax, technical values and paths remain unchanged

#### Scenario: API and capability Chinese mode
- **WHEN** an API request or capability turn resolves to Chinese
- **THEN** user-facing error details and streamed stage/status messages use the Chinese message/status entry, while structured error codes and technical diagnostics remain stable

### Requirement: English locale and technical boundaries remain stable

The system SHALL preserve the existing English locale and SHALL leave code identifiers, protocol fields, URLs, package names, model/provider/brand names, log and stack-trace text, user input, and required technical tokens unchanged unless a translated display label is explicitly selected for the user interface.

#### Scenario: English mode compatibility
- **WHEN** the effective language is English
- **THEN** the existing English product copy remains available and no Chinese value is selected

#### Scenario: Technical value display
- **WHEN** a UI renders a URL, model id, file extension, API field, code symbol, or diagnostic payload
- **THEN** the technical value remains verbatim even if its surrounding label is translated

### Requirement: Locale catalogs remain structurally compatible

The `en` and `zh` catalogs SHALL contain the same JSON files and keys, and every translated value SHALL preserve the interpolation placeholders required by the English value.

#### Scenario: Key parity
- **WHEN** the locale parity check runs
- **THEN** it reports no missing or extra `zh` files or keys relative to `en`

#### Scenario: Placeholder parity
- **WHEN** a localized string contains interpolation placeholders
- **THEN** the placeholder names and plural suffix requirements match the English catalog

### Requirement: Localization coverage is reviewable and guarded

The change SHALL maintain a coverage matrix that records each discovered user-visible English category, its source, translation path, and explicit technical exclusions, and SHALL provide static or automated checks for Web literals, locale parity, and Chinese fallback regressions.

#### Scenario: Static scan baseline
- **WHEN** the Web i18n audit and the localization coverage checks run on the official baseline
- **THEN** translatable UI literals and untranslated `zh` catalog values fail the check, while entries listed in the technical exclusion list are reported as allowed

#### Scenario: Regression detection
- **WHEN** a new user-visible English literal or missing Chinese key is introduced
- **THEN** the relevant check fails with the file/key and expected localization action
