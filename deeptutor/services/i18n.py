"""Small runtime i18n helper for backend-facing user messages."""

from __future__ import annotations

import inspect
import re
from typing import Any


def _parse_language(language: str | None) -> str:
    raw = (language or "en").strip().lower()
    normalized = raw.replace("_", "-")
    if normalized in {
        "zh-tw",
        "zh-hk",
        "zh-mo",
        "traditional chinese",
        "繁體中文",
        "繁体中文",
    } or normalized.startswith("zh-hant"):
        return "zh-tw"
    if raw.startswith("zh") or raw in {"cn", "chinese"}:
        return "zh"
    if raw.startswith("pt") or raw in {"pt-br", "portuguese", "português"}:
        return "pt"
    if raw.startswith("fr") or raw in {"french", "francais", "français"}:
        return "fr"
    if raw.replace("_", "-").split("-", 1)[0] == "tr" or raw in {"turkish", "türkçe"}:
        return "tr"
    if raw.replace("_", "-").split("-", 1)[0] == "it" or raw in {"italian", "italiano"}:
        return "it"
    if raw.replace("_", "-").split("-", 1)[0] == "hu" or raw in {"hungarian", "magyar"}:
        return "hu"
    if raw.replace("_", "-").split("-", 1)[0] == "ru" or raw in {"russian", "русский"}:
        return "ru"
    return "en"


_MESSAGES: dict[str, dict[str, str]] = {
    "it": {
        "api.content_required": "Il contenuto è obbligatorio",
        "api.invalid_channels_config": "Configurazione dei canali non valida",
        "api.partner_already_exists": "Il partner '{name}' esiste già",
        "api.partner_not_found": "Partner non trovato",
        "api.partner_not_found_or_not_running": "Partner non trovato o non in esecuzione",
        "api.partner_not_running": "Il partner non è in esecuzione",
        "api.partner_stopped_start_required": (
            "Il partner è arrestato. Avvialo prima di iniziare a chattare."
        ),
        "api.persona_already_exists": "La persona esiste già: {name}",
        "api.persona_name_required": "Il nome della persona è obbligatorio",
        "api.persona_not_found": "Persona non trovata: {name}",
        "api.soul_already_exists": "La personalità '{name}' esiste già",
        "api.soul_content_empty": "Il contenuto personalizzato della personalità è vuoto",
        "api.soul_library_not_found": "Personalità '{name}' non trovata nella libreria",
        "api.soul_not_found": "Personalità non trovata",
        "api.tool_not_found": "Strumento '{name}' non trovato",
        "cli_apps.abi_mismatch": (
            "L’applicazione CLI {app!r} è stata installata per {installed}, ma questo runtime "
            "usa {current}. Un amministratore deve reinstallare l’applicazione."
        ),
        "cli_apps.args_required": (
            "{tool} richiede un array 'args' — un argomento della riga di comando per elemento."
        ),
        "cli_apps.entry_admin_only": (
            "Le applicazioni CLI vengono installate da un amministratore; chiedi al tuo "
            "amministratore di aggiungere questa applicazione."
        ),
        "cli_apps.install_in_progress": "Questa applicazione è già in fase di installazione.",
        "cli_apps.not_in_catalog": "Nessuna applicazione CLI denominata {id!r} nel catalogo.",
        "cli_apps.not_installed": (
            "L’applicazione CLI {app!r} non è più installata in questa distribuzione."
        ),
        "cli_apps.still_running": "{app} è ancora in esecuzione ({seconds} s)",
        "mcp.configure_command_or_url": ("Server {name!r}: configura un comando (stdio) o un URL."),
        "mcp.configure_before_testing": (
            "Configura un comando (stdio) o un URL prima di eseguire il test."
        ),
        "mcp.server_error": "Server {name!r}: {error}",
        "mcp.server_missing": "Nessun server denominato {name!r} nel tuo elenco.",
        "mcp.not_oauth": ("Questo server non utilizza OAuth; fornisci invece una credenziale."),
        "mcp.oauth_callback_incomplete": "La risposta di autorizzazione era incompleta.",
        "mcp.oauth_callback_unknown": (
            "Questa autorizzazione è scaduta o è già stata completata. Riavvia la procedura."
        ),
        "mcp.oauth_done": "Autorizzazione completata. Puoi chiudere questa scheda.",
        "mcp.oauth_failed": "Autorizzazione non riuscita.",
        "mcp.catalog_entry_missing": "Nessun servizio MCP denominato {id!r} nel catalogo.",
        "mcp.entry_admin_only": (
            "Questo servizio viene eseguito come comando locale e può essere aggiunto solo "
            "da un amministratore."
        ),
        "mcp.tool_not_available": (
            "Questo strumento non è disponibile in questa chat. Possono essere chiamati solo gli "
            "strumenti elencati nel prompt."
        ),
        "sandbox.command_blocked": (
            "Errore: comando bloccato dalla protezione di sicurezza (pattern pericoloso)."
        ),
        "sandbox.disabled_for_account": "L’esecuzione del codice è disabilitata per il tuo account.",
        "sandbox.no_backend": "Nessun backend sandbox disponibile",
    },
    "tr": {
        "api.content_required": "İçerik gereklidir",
        "api.invalid_channels_config": "Geçersiz kanal yapılandırması",
        "api.partner_already_exists": "'{name}' adlı partner zaten var",
        "api.partner_not_found": "Partner bulunamadı",
        "api.partner_not_found_or_not_running": "Partner bulunamadı veya çalışmıyor",
        "api.partner_not_running": "Partner çalışmıyor",
        "api.partner_stopped_start_required": "Partner durdurulmuş. Sohbete başlamadan önce başlatın.",
        "api.persona_already_exists": "Kişilik zaten var: {name}",
        "api.persona_name_required": "Kişilik adı gereklidir",
        "api.persona_not_found": "Kişilik bulunamadı: {name}",
        "api.soul_already_exists": "'{name}' adlı kişilik zaten var",
        "api.soul_content_empty": "Özel kişilik içeriği boş",
        "api.soul_library_not_found": "'{name}' adlı kişilik kitaplıkta bulunamadı",
        "api.soul_not_found": "Kişilik bulunamadı",
        "api.tool_not_found": "'{name}' aracı bulunamadı",
        "cli_apps.abi_mismatch": "{app!r} CLI uygulaması {installed} için kurulmuş, ancak bu çalışma zamanı {current} kullanıyor. Bir yöneticinin uygulamayı yeniden kurması gerekiyor.",
        "cli_apps.args_required": "{tool} bir 'args' dizisi gerektirir — her öğede bir komut satırı argümanı olmalıdır.",
        "cli_apps.entry_admin_only": "CLI uygulamalarını bir yönetici kurar; bu uygulamayı eklemesini yöneticinizden isteyin.",
        "cli_apps.install_in_progress": "Bu uygulama zaten kuruluyor.",
        "cli_apps.not_in_catalog": "Katalogda {id!r} adlı CLI uygulaması yok.",
        "cli_apps.not_installed": "{app!r} CLI uygulaması artık bu dağıtımda kurulu değil.",
        "cli_apps.still_running": "{app} hâlâ çalışıyor ({seconds} sn)",
        "mcp.configure_command_or_url": "{name!r} sunucusu: bir komut (stdio) veya URL yapılandırın.",
        "mcp.configure_before_testing": "Test etmeden önce bir komut (stdio) veya URL yapılandırın.",
        "mcp.server_error": "{name!r} sunucusu: {error}",
        "mcp.server_missing": "Listenizde {name!r} adlı sunucu yok.",
        "mcp.not_oauth": "Bu sunucu OAuth kullanmıyor; bunun yerine kimlik bilgisi girin.",
        "mcp.oauth_callback_incomplete": "Yetkilendirme yanıtı eksikti.",
        "mcp.oauth_callback_unknown": "Bu yetkilendirmenin süresi dolmuş veya zaten tamamlanmış. Yeniden başlatın.",
        "mcp.oauth_done": "Yetkilendirme tamamlandı. Bu sekmeyi kapatabilirsiniz.",
        "mcp.oauth_failed": "Yetkilendirme başarısız oldu.",
        "mcp.catalog_entry_missing": "Katalogda {id!r} adlı MCP hizmeti yok.",
        "mcp.entry_admin_only": "Bu hizmet yerel bir komut olarak çalışır ve yalnızca bir yönetici tarafından eklenebilir.",
        "mcp.tool_not_available": "Bu araç bu sohbette kullanılamıyor. Yalnızca prompt içinde listelenen araçlar çağrılabilir.",
        "sandbox.command_blocked": "Hata: komut güvenlik denetimi tarafından engellendi (tehlikeli kalıp).",
        "sandbox.disabled_for_account": "Hesabınız için kod çalıştırma devre dışı bırakılmış.",
        "sandbox.no_backend": "Kullanılabilir sandbox arka ucu yok",
    },
    "pt": {
        "api.content_required": "o conteúdo é obrigatório",
        "api.invalid_channels_config": "Configuração de canais inválida",
        "api.partner_already_exists": "O parceiro '{name}' já existe",
        "api.partner_not_found": "Parceiro não encontrado",
        "api.partner_not_found_or_not_running": "Parceiro não encontrado ou não está em execução",
        "api.partner_not_running": "Parceiro não está em execução",
        "api.partner_stopped_start_required": "O parceiro está parado. Inicie-o antes de conversar.",
        "api.persona_already_exists": "A persona já existe: {name}",
        "api.persona_name_required": "O nome da persona é obrigatório",
        "api.persona_not_found": "Persona não encontrada: {name}",
        "api.soul_already_exists": "A personalidade '{name}' já existe",
        "api.soul_content_empty": "O conteúdo da personalidade personalizada está vazio",
        "api.soul_library_not_found": "A personalidade '{name}' não foi encontrada na biblioteca",
        "api.soul_not_found": "Personalidade não encontrada",
        "api.tool_not_found": "Ferramenta '{name}' não encontrada",
        "cli_apps.abi_mismatch": "O app de CLI {app!r} foi instalado para {installed}, mas este ambiente é {current}. Um administrador precisa reinstalá-lo.",
        "cli_apps.args_required": "{tool} precisa de uma lista 'args' — um argumento de linha de comando por elemento.",
        "cli_apps.entry_admin_only": "Os aplicativos de linha de comando são instalados por um administrador; peça ao seu administrador para adicionar este.",
        "cli_apps.install_in_progress": "Esse app já está sendo instalado.",
        "cli_apps.not_in_catalog": "Nenhum app de CLI chamado {id!r} no catálogo.",
        "cli_apps.not_installed": "O app de CLI {app!r} não está mais instalado nesta implantação.",
        "cli_apps.still_running": "{app} ainda está em execução ({seconds}s)",
        "mcp.configure_command_or_url": "Servidor {name!r}: configure um comando (stdio) ou uma URL.",
        "mcp.configure_before_testing": "Configure um comando (stdio) ou uma URL antes de testar.",
        "mcp.server_error": "Servidor {name!r}: {error}",
        "mcp.server_missing": "Nenhum servidor chamado {name!r} na sua lista.",
        "mcp.not_oauth": "Este servidor não usa OAuth; forneça uma credencial.",
        "mcp.oauth_callback_incomplete": "A resposta de autorização está incompleta.",
        "mcp.oauth_callback_unknown": "Essa autorização expirou ou já foi concluída. Inicie-a novamente.",
        "mcp.oauth_done": "Autorizado. Você pode fechar esta aba.",
        "mcp.oauth_failed": "Falha na autorização.",
        "mcp.catalog_entry_missing": "Nenhum serviço MCP chamado {id!r} no catálogo.",
        "mcp.entry_admin_only": "Este serviço é executado como um comando local e só pode ser adicionado por um administrador.",
        "mcp.tool_not_available": "Esta ferramenta não está disponível nesta conversa. Apenas as ferramentas listadas no prompt podem ser chamadas.",
        "sandbox.command_blocked": "Erro: comando bloqueado pela proteção de segurança (padrão perigoso).",
        "sandbox.disabled_for_account": "A execução de código está desativada para a sua conta.",
        "sandbox.no_backend": "nenhum backend de ambiente isolado disponível",
    },
    "en": {
        "api.content_required": "content is required",
        "api.invalid_channels_config": "Invalid channels config",
        "api.partner_already_exists": "Partner '{name}' already exists",
        "api.partner_not_found": "Partner not found",
        "api.partner_not_found_or_not_running": "Partner not found or not running",
        "api.partner_not_running": "Partner not running",
        "api.partner_stopped_start_required": "Partner is stopped. Start it before chatting.",
        "api.persona_already_exists": "Persona already exists: {name}",
        "api.persona_name_required": "Persona name is required",
        "api.persona_not_found": "Persona not found: {name}",
        "api.soul_already_exists": "Soul '{name}' already exists",
        "api.soul_content_empty": "Custom soul content is empty",
        "api.soul_library_not_found": "Soul '{name}' not found in library",
        "api.soul_not_found": "Soul not found",
        "api.tool_not_found": "Tool '{name}' not found",
        "api.attachment_backend_unavailable": "Attachment backend not servable",
        "api.attachment_not_found": "Attachment not found",
        "api.book_not_found": "Book not found",
        "api.page_not_found": "Page not found",
        "api.learning_capture_not_found": "Learning capture not found",
        "api.spine_not_found": "Spine not found",
        "api.source_text_required": "source_text is required",
        "api.user_intent_required": "user_intent is required",
        "api.book_creation_not_allowed": "Book creation is not allowed",
        "api.operation_not_found": "Operation not found",
        "api.tool_call_not_found": "Tool call not found",
        "api.document_not_found": "Document not found",
        "api.course_not_found": "Course not found",
        "api.syllabus_unit_not_found": "Syllabus unit not found",
        "api.unknown_resource_kind": "Unknown resource kind",
        "api.course_resource_not_found": "Course resource not found",
        "api.unknown_source_library": "Unknown source library",
        "api.unknown_learning_library": "Unknown learning library",
        "api.entry_not_found": "Entry not found",
        "api.file_not_found": "File not found",
        "api.file_not_found_on_disk": "File not found on disk",
        "api.invalid_preview_source": "Invalid preview source",
        "api.preview_source_local_file": "Preview source must be a local file",
        "api.invalid_preview_source_query": "Invalid preview source query",
        "api.conflicting_workspace_scopes": "Conflicting workspace scopes",
        "api.preview_source_not_found": "Preview source not found",
        "api.unsupported_preview_source_url": "Unsupported preview source URL",
        "api.unsupported_office_file_type": "Unsupported Office file type",
        "api.no_sessions_to_import": "No sessions to import",
        "api.invalid_folder_path": "Invalid folder path",
        "api.access_denied": "Access denied",
        "api.mastery_topic_not_found": "Mastery topic not found",
        "api.memory_entry_not_found": "entry not found",
        "api.memory_entry_not_found_l2": "entry not found in any L2 doc",
        "api.memory_layer_invalid": "layer must be L2 or L3",
        "api.not_authenticated": "Not authenticated",
        "api.invalid_or_expired_token": "Invalid or expired token",
        "api.admin_access_required": "Admin access required",
        "api.incorrect_email_or_password": "Incorrect email or password",
        "api.incorrect_username_or_password": "Incorrect username or password",
        "api.incorrect_device_credentials": "Incorrect device credentials",
        "api.device_credentials_builtin_only": "Device credentials require built-in authentication.",
        "api.device_credentials_pocketbase_unsupported": "Device credentials are not supported in PocketBase mode.",
        "api.invalid_authorization_header": "Missing or malformed Authorization header.",
        "api.invalid_authorization_format": "Invalid Authorization format.",
        "api.invalid_device_credentials": "Invalid device credentials.",
        "api.upload_filename_required": "The upload has no filename.",
        "api.only_docx_import": "Only .docx files can be imported.",
        "api.invalid_book_id": "Invalid book_id",
        "api.learning_modules_required": "At least one learning module is required",
        "api.invalid_capture_status": "Invalid capture status: {status}",
        "api.invalid_proposal": "Invalid proposal: {error}",
        "api.device_not_found": "Device {device_id} not found.",
        "api.unknown_memory_surface": "unknown surface {surface}",
        "api.unknown_memory_l3_slot": "unknown L3 slot {slot}",
        "cli.app_help": "DeepTutor CLI – agent-first interface for capabilities, tools, and knowledge.",
        "cli.partner_help": "Manage partners (IM-connected companions).",
        "cli.chat_help": "Interactive chat REPL.",
        "cli.kb_help": "Manage knowledge bases.",
        "cli.memory_help": "View and manage lightweight memory.",
        "cli.session_help": "Manage shared sessions.",
        "cli.notebook_help": "Manage notebooks and imported markdown records.",
        "cli.provider_help": "Manage provider OAuth login.",
        "cli.book_help": "Manage interactive Books (BookEngine).",
        "cli.workspace_help": "Manage the user content workspace.",
        "cli.skill_help": "Manage skills and install from hubs (ClawHub, …).",
        "cli.plugin_help": "List plugins.",
        "cli.config_help": "Inspect and apply configuration.",
        "cli.no_kb": "No knowledge bases found.",
        "cli.no_books": "No books yet.",
        "cli.knowledge_bases": "Knowledge Bases",
        "cli.kb_not_found": "Knowledge base '{name}' not found: {error}",
        "cli.kb_set_default_failed": "Failed to set default KB '{name}': {error}",
        "cli.kb_set_default_ok": "Set '{name}' as default knowledge base.",
        "cli.kb_exists": "Knowledge base '{name}' already exists.",
        "cli.kb_docs_required": "Provide at least one supported document (--doc or --docs-dir).",
        "cli.kb_creating": "Creating KB {name} with {count} document(s) via LlamaIndex...",
        "cli.kb_create_failed": "KB creation failed: {error}",
        "cli.kb_created": "Knowledge base created successfully.",
        "cli.session_not_found": "Session not found: {session}",
        "cli.no_active_session": "No active session yet — send a message first.",
        "cli.interrupted": "Interrupted — turn cancelled.",
        "cli.error": "Error: {error}",
        "cli.done": "Done",
        "cli.failed": "Failed",
        "cli.no_partners": "No partners configured.",
        "cli.no_notebook": "Notebook not found: {id}",
        "cli.no_record": "Record not found: {id}",
        "cli.required_option": "Provide at least one supported document (--doc or --docs-dir).",
        "cli.doctor_passed": "Required checks passed.",
        "cli.doctor_failed": "One or more required checks failed.",
        "cli.memory_unknown_doc": "Unknown doc: {target}.",
        "cli.memory_unknown_target": "Unknown target: {target}",
        "cli.memory_cleared_all": "Cleared all memory.",
        "cli.memory_cleared_trace": "Cleared all L1 trace.",
        "cli.memory_cleared_surface": "Cleared L1 trace for {target}.",
        "cli.codex_login_ok": "OpenAI Codex sign-in succeeded. Models available: {count}.",
        "cli.codex_active_model": "Codex is the active model: {model}",
        "cli.codex_select_model": "Select a Codex model in Settings to start using it.",
        "cli.codex_login_incomplete": "OpenAI Codex sign-in did not complete: {error}",
        "cli.codex_login_cancelled": "Cancelled the OpenAI Codex sign-in.",
        "cli.codex_login_failed": "OpenAI Codex sign-in failed: {error}",
        "cli.copilot_auth_ok": "GitHub Copilot auth validation succeeded.",
        "cli.copilot_saved": "GitHub sign-in saved in DeepTutor's owner-private storage. Validating Copilot...",
        "cli.copilot_no_models": "No usable GitHub Copilot models are available for this account.",
        "cli.copilot_login_failed": "GitHub Copilot login failed: {error}",
        "cli.copilot_credential_storage_failed": (
            "GitHub Copilot login failed: could not access local credential storage."
        ),
        "cli.current_account": "current account",
        "cli.copilot_login_ok": "GitHub Copilot login succeeded for {account}.",
        "cli.copilot_model_validated": "Validated model access: {model}",
        "cli_apps.abi_mismatch": (
            "The CLI app {app!r} was installed for {installed} but this runtime is "
            "{current}. An administrator needs to reinstall it."
        ),
        "cli_apps.args_required": (
            "{tool} needs an 'args' array — one command-line argument per element."
        ),
        "cli_apps.entry_admin_only": (
            "CLI apps are installed by an administrator; ask yours to add this one."
        ),
        "cli_apps.install_in_progress": "That app is already being installed.",
        "cli_apps.not_in_catalog": "No CLI app named {id!r} in the catalog.",
        "cli_apps.not_installed": (
            "The CLI app {app!r} is not installed on this deployment any more."
        ),
        "cli_apps.still_running": "{app} is still running ({seconds}s)",
        "mcp.configure_command_or_url": "Server {name!r}: configure either a command (stdio) or a url.",
        "mcp.configure_before_testing": "Configure either a command (stdio) or a url before testing.",
        "mcp.server_error": "Server {name!r}: {error}",
        "mcp.server_missing": "No server named {name!r} in your list.",
        "mcp.not_oauth": "This server does not use OAuth; give it a credential instead.",
        "mcp.oauth_callback_incomplete": "The authorization response was incomplete.",
        "mcp.oauth_callback_unknown": "That authorization has expired or already completed. Start it again.",
        "mcp.oauth_done": "Authorized. You can close this tab.",
        "mcp.oauth_failed": "Authorization failed.",
        "mcp.catalog_entry_missing": "No MCP service named {id!r} in the catalog.",
        "mcp.entry_admin_only": (
            "This service runs as a local command and can only be added by an administrator."
        ),
        "mcp.tool_not_available": (
            "This tool is not available in this conversation. "
            "Only the tools listed in the prompt can be called."
        ),
        "sandbox.command_blocked": "Error: command blocked by safety guard (dangerous pattern).",
        "sandbox.disabled_for_account": "Code execution is disabled for your account.",
        "sandbox.no_backend": "no sandbox backend available",
    },
    "zh": {
        "api.content_required": "content 不能为空",
        "api.invalid_channels_config": "渠道配置无效",
        "api.partner_already_exists": "伙伴 '{name}' 已存在",
        "api.partner_not_found": "未找到伙伴",
        "api.partner_not_found_or_not_running": "未找到伙伴或伙伴未运行",
        "api.partner_not_running": "伙伴未运行",
        "api.partner_stopped_start_required": "伙伴已停止。请先启动后再聊天。",
        "api.persona_already_exists": "Persona 已存在：{name}",
        "api.persona_name_required": "Persona 名称不能为空",
        "api.persona_not_found": "未找到 Persona：{name}",
        "api.soul_already_exists": "Soul '{name}' 已存在",
        "api.soul_content_empty": "自定义 soul 内容为空",
        "api.soul_library_not_found": "素材库中未找到 soul '{name}'",
        "api.soul_not_found": "未找到 soul",
        "api.tool_not_found": "未找到工具 '{name}'",
        "api.attachment_backend_unavailable": "附件后端不可用",
        "api.attachment_not_found": "未找到附件",
        "api.book_not_found": "未找到书籍",
        "api.page_not_found": "未找到页面",
        "api.learning_capture_not_found": "未找到学习记录",
        "api.spine_not_found": "未找到目录骨架",
        "api.source_text_required": "source_text 不能为空",
        "api.user_intent_required": "user_intent 不能为空",
        "api.book_creation_not_allowed": "不允许创建书籍",
        "api.operation_not_found": "未找到操作",
        "api.tool_call_not_found": "未找到工具调用",
        "api.document_not_found": "未找到文档",
        "api.course_not_found": "未找到课程",
        "api.syllabus_unit_not_found": "未找到课程单元",
        "api.unknown_resource_kind": "未知资源类型",
        "api.course_resource_not_found": "未找到课程资源",
        "api.unknown_source_library": "未知来源库",
        "api.unknown_learning_library": "未知学习库",
        "api.entry_not_found": "未找到条目",
        "api.file_not_found": "未找到文件",
        "api.file_not_found_on_disk": "磁盘上未找到文件",
        "api.invalid_preview_source": "预览来源无效",
        "api.preview_source_local_file": "预览来源必须是本地文件",
        "api.invalid_preview_source_query": "预览来源查询无效",
        "api.conflicting_workspace_scopes": "工作区范围冲突",
        "api.preview_source_not_found": "未找到预览来源",
        "api.unsupported_preview_source_url": "不支持的预览来源 URL",
        "api.unsupported_office_file_type": "不支持的 Office 文件类型",
        "api.no_sessions_to_import": "没有可导入的会话",
        "api.invalid_folder_path": "文件夹路径无效",
        "api.access_denied": "拒绝访问",
        "api.mastery_topic_not_found": "未找到掌握路径主题",
        "api.memory_entry_not_found": "未找到条目",
        "api.memory_entry_not_found_l2": "所有 L2 文档中都未找到条目",
        "api.memory_layer_invalid": "layer 必须是 L2 或 L3",
        "api.not_authenticated": "未认证",
        "api.invalid_or_expired_token": "令牌无效或已过期",
        "api.admin_access_required": "需要管理员权限",
        "api.incorrect_email_or_password": "邮箱或密码错误",
        "api.incorrect_username_or_password": "用户名或密码错误",
        "api.incorrect_device_credentials": "设备凭据错误",
        "api.device_credentials_builtin_only": "设备凭据需要使用内置认证。",
        "api.device_credentials_pocketbase_unsupported": "PocketBase 模式不支持设备凭据。",
        "api.invalid_authorization_header": "缺少或格式错误的 Authorization 请求头。",
        "api.invalid_authorization_format": "Authorization 格式无效。",
        "api.invalid_device_credentials": "设备凭据无效。",
        "api.upload_filename_required": "上传内容缺少文件名。",
        "api.only_docx_import": "只能导入 .docx 文件。",
        "api.invalid_book_id": "book_id 无效",
        "api.learning_modules_required": "至少需要一个学习模块",
        "api.invalid_capture_status": "学习记录状态无效：{status}",
        "api.invalid_proposal": "提案无效：{error}",
        "api.device_not_found": "未找到设备 {device_id}。",
        "api.unknown_memory_surface": "未知 surface {surface}",
        "api.unknown_memory_l3_slot": "未知 L3 槽位 {slot}",
        "cli.app_help": "DeepTutor 命令行工具——用于能力、工具和知识库的智能体原生入口。",
        "cli.partner_help": "管理伙伴（即时通讯连接的陪伴者）。",
        "cli.chat_help": "交互式聊天 REPL。",
        "cli.kb_help": "管理知识库。",
        "cli.memory_help": "查看和管理轻量记忆。",
        "cli.session_help": "管理共享会话。",
        "cli.notebook_help": "管理笔记本和导入的 Markdown 记录。",
        "cli.provider_help": "管理服务商 OAuth 登录。",
        "cli.book_help": "管理交互式 BookEngine 书籍。",
        "cli.workspace_help": "管理用户内容工作区。",
        "cli.skill_help": "管理技能并从 Hub（ClawHub 等）安装。",
        "cli.plugin_help": "列出插件。",
        "cli.config_help": "查看并应用配置。",
        "cli.no_kb": "未找到知识库。",
        "cli.no_books": "暂时没有书籍。",
        "cli.knowledge_bases": "知识库",
        "cli.kb_not_found": "未找到知识库“{name}”：{error}",
        "cli.kb_set_default_failed": "设置默认知识库“{name}”失败：{error}",
        "cli.kb_set_default_ok": "已将“{name}”设为默认知识库。",
        "cli.kb_exists": "知识库“{name}”已存在。",
        "cli.kb_docs_required": "请至少提供一个支持的文档（--doc 或 --docs-dir）。",
        "cli.kb_creating": "正在通过 LlamaIndex 用 {count} 个文档创建知识库 {name}……",
        "cli.kb_create_failed": "知识库创建失败：{error}",
        "cli.kb_created": "知识库创建成功。",
        "cli.session_not_found": "未找到会话：{session}",
        "cli.no_active_session": "当前还没有活动会话——请先发送消息。",
        "cli.interrupted": "已中断——本轮已取消。",
        "cli.error": "错误：{error}",
        "cli.done": "完成",
        "cli.failed": "失败",
        "cli.no_partners": "尚未配置伙伴。",
        "cli.no_notebook": "未找到笔记本：{id}",
        "cli.no_record": "未找到记录：{id}",
        "cli.required_option": "请至少提供一个支持的文档（--doc 或 --docs-dir）。",
        "cli.doctor_passed": "必需检查已通过。",
        "cli.doctor_failed": "一个或多个必需检查失败。",
        "cli.memory_unknown_doc": "未知文档：{target}。",
        "cli.memory_unknown_target": "未知目标：{target}",
        "cli.memory_cleared_all": "已清除全部记忆。",
        "cli.memory_cleared_trace": "已清除全部 L1 轨迹。",
        "cli.memory_cleared_surface": "已清除 {target} 的 L1 轨迹。",
        "cli.codex_login_ok": "OpenAI Codex 登录成功。可用模型：{count} 个。",
        "cli.codex_active_model": "当前激活的 Codex 模型：{model}",
        "cli.codex_select_model": "请在设置中选择 Codex 模型后开始使用。",
        "cli.codex_login_incomplete": "OpenAI Codex 登录未完成：{error}",
        "cli.codex_login_cancelled": "已取消 OpenAI Codex 登录。",
        "cli.codex_login_failed": "OpenAI Codex 登录失败：{error}",
        "cli.copilot_auth_ok": "GitHub Copilot 身份验证成功。",
        "cli.copilot_saved": "GitHub 登录信息已保存到 DeepTutor 当前账号的私有目录，正在验证 Copilot……",
        "cli.copilot_no_models": "此账号没有可用的 GitHub Copilot 模型。",
        "cli.copilot_login_failed": "GitHub Copilot 登录失败：{error}",
        "cli.copilot_credential_storage_failed": "GitHub Copilot 登录失败：无法访问本机凭据存储。",
        "cli.current_account": "当前账号",
        "cli.copilot_login_ok": "GitHub Copilot 账号 {account} 登录成功。",
        "cli.copilot_model_validated": "已验证模型访问权限：{model}",
        "cli_apps.abi_mismatch": (
            "CLI 应用 {app!r} 是为 {installed} 安装的，当前运行环境是 {current}，需要管理员重新安装。"
        ),
        "cli_apps.args_required": "{tool} 需要 args 数组：每个命令行参数占一个元素。",
        "cli_apps.entry_admin_only": "CLI 应用由管理员安装，请联系管理员添加。",
        "cli_apps.install_in_progress": "该应用正在安装中。",
        "cli_apps.not_in_catalog": "目录中没有名为 {id!r} 的 CLI 应用。",
        "cli_apps.not_installed": "CLI 应用 {app!r} 已不在本部署中。",
        "cli_apps.still_running": "{app} 仍在运行（已 {seconds} 秒）",
        "mcp.configure_command_or_url": "服务器 {name!r}：请配置 command（stdio）或 url。",
        "mcp.configure_before_testing": "测试前请先配置 command（stdio）或 url。",
        "mcp.server_error": "服务器 {name!r}：{error}",
        "mcp.server_missing": "你的列表中没有名为 {name!r} 的服务器。",
        "mcp.not_oauth": "该服务器不使用 OAuth，请改为填写凭据。",
        "mcp.oauth_callback_incomplete": "授权回调信息不完整。",
        "mcp.oauth_callback_unknown": "该授权已过期或已完成，请重新发起。",
        "mcp.oauth_done": "已授权，可以关闭此页。",
        "mcp.oauth_failed": "授权失败。",
        "mcp.catalog_entry_missing": "目录中没有名为 {id!r} 的 MCP 服务。",
        "mcp.entry_admin_only": "该服务以本地命令方式运行，只能由管理员添加。",
        "mcp.tool_not_available": "该工具在本次对话中不可用，只能调用提示中列出的工具。",
        "sandbox.command_blocked": "错误：命令被安全防护拦截（匹配危险模式）。",
        "sandbox.disabled_for_account": "你的账号已禁用代码执行。",
        "sandbox.no_backend": "没有可用的沙箱后端",
    },
    "zh-tw": {
        "api.content_required": "content 不能為空",
        "api.invalid_channels_config": "頻道設定無效",
        "api.partner_already_exists": "夥伴 '{name}' 已存在",
        "api.partner_not_found": "找不到夥伴",
        "api.partner_not_found_or_not_running": "找不到夥伴或夥伴未執行",
        "api.partner_not_running": "夥伴未執行",
        "api.partner_stopped_start_required": "夥伴已停止。請先啟動後再開始對話。",
        "api.persona_already_exists": "Persona 已存在：{name}",
        "api.persona_name_required": "Persona 名稱不能為空",
        "api.persona_not_found": "找不到 Persona：{name}",
        "api.soul_already_exists": "Soul '{name}' 已存在",
        "api.soul_content_empty": "自訂 soul 內容為空",
        "api.soul_library_not_found": "資源庫中找不到 soul '{name}'",
        "api.soul_not_found": "找不到 soul",
        "api.tool_not_found": "找不到工具 '{name}'",
        "cli_apps.abi_mismatch": (
            "CLI 應用程式 {app!r} 是為 {installed} 安裝的，目前執行環境為 {current}，需要管理員重新安裝。"
        ),
        "cli_apps.args_required": "{tool} 需要 args 陣列：每個命令列參數佔一個元素。",
        "cli_apps.entry_admin_only": "CLI 應用程式由管理員安裝，請聯絡管理員新增。",
        "cli_apps.install_in_progress": "該應用程式正在安裝中。",
        "cli_apps.not_in_catalog": "目錄中沒有名為 {id!r} 的 CLI 應用程式。",
        "cli_apps.not_installed": "CLI 應用程式 {app!r} 已不在本部署中。",
        "cli_apps.still_running": "{app} 仍在執行中（已 {seconds} 秒）",
        "mcp.configure_command_or_url": "伺服器 {name!r}：請設定 command（stdio）或 url。",
        "mcp.configure_before_testing": "測試前請先設定 command（stdio）或 url。",
        "mcp.server_error": "伺服器 {name!r}：{error}",
        "mcp.server_missing": "你的清單中沒有名為 {name!r} 的伺服器。",
        "mcp.not_oauth": "該伺服器不使用 OAuth，請改為填寫憑證。",
        "mcp.oauth_callback_incomplete": "授權回呼資訊不完整。",
        "mcp.oauth_callback_unknown": "該授權已過期或已完成，請重新發起。",
        "mcp.oauth_done": "已完成授權，可以關閉此分頁。",
        "mcp.oauth_failed": "授權失敗。",
        "mcp.catalog_entry_missing": "目錄中沒有名為 {id!r} 的 MCP 服務。",
        "mcp.entry_admin_only": "該服務以本機命令方式執行，只能由管理員新增。",
        "mcp.tool_not_available": "該工具在本次對話中無法使用，只能呼叫提示中列出的工具。",
        "sandbox.command_blocked": "錯誤：命令被安全防護攔截（符合危險模式）。",
        "sandbox.disabled_for_account": "你的帳號已停用程式碼執行。",
        "sandbox.no_backend": "沒有可用的沙箱後端",
    },
    "fr": {
        "api.content_required": "le contenu est requis",
        "api.invalid_channels_config": "Configuration des canaux invalide",
        "api.partner_already_exists": "Le partenaire « {name} » existe déjà",
        "api.partner_not_found": "Partenaire introuvable",
        "api.partner_not_found_or_not_running": "Partenaire introuvable ou non démarré",
        "api.partner_not_running": "Le partenaire n’est pas démarré",
        "api.partner_stopped_start_required": (
            "Le partenaire est arrêté. Démarrez-le avant de discuter."
        ),
        "api.persona_already_exists": "Le persona existe déjà : {name}",
        "api.persona_name_required": "Le nom du persona est requis",
        "api.persona_not_found": "Persona introuvable : {name}",
        "api.soul_already_exists": "Le soul « {name} » existe déjà",
        "api.soul_content_empty": "Le contenu personnalisé du soul est vide",
        "api.soul_library_not_found": "Soul « {name} » introuvable dans la bibliothèque",
        "api.soul_not_found": "Soul introuvable",
        "api.tool_not_found": "Outil « {name} » introuvable",
        "cli_apps.abi_mismatch": (
            "L’application CLI {app!r} a été installée pour {installed}, mais ce runtime "
            "est {current}. Un administrateur doit la réinstaller."
        ),
        "cli_apps.args_required": (
            "{tool} nécessite un tableau « args » — un argument de ligne de commande par élément."
        ),
        "cli_apps.entry_admin_only": (
            "Les applications CLI sont installées par un administrateur ; "
            "demandez-lui d’ajouter celle-ci."
        ),
        "cli_apps.install_in_progress": "Cette application est déjà en cours d’installation.",
        "cli_apps.not_in_catalog": "Aucune application CLI nommée {id!r} dans le catalogue.",
        "cli_apps.not_installed": (
            "L’application CLI {app!r} n’est plus installée sur ce déploiement."
        ),
        "cli_apps.still_running": "{app} est toujours en cours d’exécution ({seconds} s)",
        "mcp.configure_command_or_url": (
            "Serveur {name!r} : configurez soit une command (stdio), soit une url."
        ),
        "mcp.configure_before_testing": (
            "Configurez une command (stdio) ou une url avant de tester."
        ),
        "mcp.server_error": "Serveur {name!r} : {error}",
        "mcp.server_missing": "Aucun serveur nommé {name!r} dans votre liste.",
        "mcp.not_oauth": ("Ce serveur n’utilise pas OAuth ; fournissez-lui plutôt un identifiant."),
        "mcp.oauth_callback_incomplete": "La réponse d’autorisation est incomplète.",
        "mcp.oauth_callback_unknown": (
            "Cette autorisation a expiré ou est déjà terminée. Recommencez."
        ),
        "mcp.oauth_done": "Autorisé. Vous pouvez fermer cet onglet.",
        "mcp.oauth_failed": "L’autorisation a échoué.",
        "mcp.catalog_entry_missing": "Aucun service MCP nommé {id!r} dans le catalogue.",
        "mcp.entry_admin_only": (
            "Ce service s’exécute comme commande locale et ne peut être ajouté que "
            "par un administrateur."
        ),
        "mcp.tool_not_available": (
            "Cet outil n’est pas disponible dans cette conversation. Seuls les outils "
            "listés dans l’invite peuvent être appelés."
        ),
        "sandbox.command_blocked": (
            "Erreur : commande bloquée par le garde-fou de sécurité (motif dangereux)."
        ),
        "sandbox.disabled_for_account": "L’exécution de code est désactivée pour votre compte.",
        "sandbox.no_backend": "aucun backend de bac à sable disponible",
    },
    "hu": {
        "api.content_required": "a tartalom kötelező",
        "api.invalid_channels_config": "Érvénytelen csatornabeállítás",
        "api.partner_already_exists": "'{name}' nevű partner már létezik",
        "api.partner_not_found": "A partner nem található",
        "api.partner_not_found_or_not_running": "A partner nem található vagy nem fut",
        "api.partner_not_running": "A partner nem fut",
        "api.partner_stopped_start_required": "A partner le van állítva. Beszélgetés előtt indítsa el.",
        "api.persona_already_exists": "A persona már létezik: {name}",
        "api.persona_name_required": "A persona neve kötelező",
        "api.persona_not_found": "A persona nem található: {name}",
        "api.soul_already_exists": "A(z) '{name}' soul már létezik",
        "api.soul_content_empty": "Az egyéni soul tartalma üres",
        "api.soul_library_not_found": "A(z) '{name}' soul nem található a könyvtárban",
        "api.soul_not_found": "A soul nem található",
        "api.tool_not_found": "A(z) '{name}' eszköz nem található",
        "cli_apps.abi_mismatch": (
            "A(z) {app!r} CLI-alkalmazás {installed} rendszerre települt, de ez a futókörnyezet "
            "{current}. A rendszergazdának újra kell telepítenie."
        ),
        "cli_apps.args_required": (
            "{tool} egy 'args' tömböt vár — elemenként egy parancssori argumentumot."
        ),
        "cli_apps.entry_admin_only": (
            "A CLI-alkalmazásokat a rendszergazda telepíti; kérje meg, hogy adja hozzá ezt is."
        ),
        "cli_apps.install_in_progress": "Ez az alkalmazás már telepítés alatt áll.",
        "cli_apps.not_in_catalog": "Nincs {id!r} nevű CLI-alkalmazás a katalógusban.",
        "cli_apps.not_installed": (
            "A(z) {app!r} CLI-alkalmazás már nincs telepítve ezen a telepítésen."
        ),
        "cli_apps.still_running": "{app} még fut ({seconds} s)",
        "mcp.configure_command_or_url": "{name!r} kiszolgáló: állítson be vagy egy parancsot (stdio), vagy egy url-t.",
        "mcp.configure_before_testing": "Tesztelés előtt állítson be vagy egy parancsot (stdio), vagy egy url-t.",
        "mcp.server_error": "{name!r} kiszolgáló: {error}",
        "mcp.server_missing": "Nincs {name!r} nevű kiszolgáló a listáján.",
        "mcp.not_oauth": "Ez a kiszolgáló nem használ OAuth-ot; adjon meg inkább egy hitelesítő adatot.",
        "mcp.oauth_callback_incomplete": "Az engedélyezési válasz hiányos volt.",
        "mcp.oauth_callback_unknown": "Ez az engedélyezés lejárt vagy már befejeződött. Indítsa újra.",
        "mcp.oauth_done": "Engedélyezve. Bezárhatja ezt a lapot.",
        "mcp.oauth_failed": "Az engedélyezés nem sikerült.",
        "mcp.catalog_entry_missing": "Nincs {id!r} nevű MCP-szolgáltatás a katalógusban.",
        "mcp.entry_admin_only": (
            "Ez a szolgáltatás helyi parancsként fut, ezért csak rendszergazda adhatja hozzá."
        ),
        "mcp.tool_not_available": (
            "Ez az eszköz ebben a beszélgetésben nem érhető el. "
            "Csak a promptban felsorolt eszközök hívhatók."
        ),
        "sandbox.command_blocked": "Hiba: a parancsot a biztonsági őr blokkolta (veszélyes minta).",
        "sandbox.disabled_for_account": "A kódvégrehajtás ki van kapcsolva az Ön fiókjában.",
        "sandbox.no_backend": "nincs elérhető sandbox-háttér",
    },
    "ru": {
        "api.content_required": "Содержимое обязательно",
        "api.invalid_channels_config": "Недопустимая конфигурация каналов",
        "api.partner_already_exists": "Партнёр «{name}» уже существует",
        "api.partner_not_found": "Партнёр не найден",
        "api.partner_not_found_or_not_running": "Партнёр не найден или не запущен",
        "api.partner_not_running": "Партнёр не запущен",
        "api.partner_stopped_start_required": "Партнёр остановлен. Запустите его, чтобы начать чат.",
        "api.persona_already_exists": "Персона уже существует: {name}",
        "api.persona_name_required": "Укажите имя персоны",
        "api.persona_not_found": "Персона не найдена: {name}",
        "api.soul_already_exists": "Характер «{name}» уже существует",
        "api.soul_content_empty": "Текст пользовательского характера пуст",
        "api.soul_library_not_found": "Характер «{name}» не найден в библиотеке",
        "api.soul_not_found": "Характер не найден",
        "api.tool_not_found": "Инструмент «{name}» не найден",
        "cli_apps.abi_mismatch": (
            "CLI-приложение {app!r} установлено для {installed}, а эта среда выполнения — "
            "{current}. Администратору нужно переустановить его."
        ),
        "cli_apps.args_required": (
            "{tool} ожидает массив 'args' — по одному аргументу командной строки на элемент."
        ),
        "cli_apps.entry_admin_only": (
            "CLI-приложения устанавливает администратор; попросите его добавить это приложение."
        ),
        "cli_apps.install_in_progress": "Это приложение уже устанавливается.",
        "cli_apps.not_in_catalog": "В каталоге нет CLI-приложения {id!r}.",
        "cli_apps.not_installed": "CLI-приложение {app!r} больше не установлено в этом развёртывании.",
        "cli_apps.still_running": "{app} всё ещё выполняется ({seconds} с)",
        "mcp.configure_command_or_url": "Сервер {name!r}: укажите команду (stdio) или URL.",
        "mcp.configure_before_testing": "Перед проверкой укажите команду (stdio) или URL.",
        "mcp.server_error": "Сервер {name!r}: {error}",
        "mcp.server_missing": "В вашем списке нет сервера {name!r}.",
        "mcp.not_oauth": "Этот сервер не использует OAuth; укажите для него учётные данные.",
        "mcp.oauth_callback_incomplete": "Ответ авторизации неполный.",
        "mcp.oauth_callback_unknown": "Срок этой авторизации истёк, или она уже завершена. Начните заново.",
        "mcp.oauth_done": "Авторизация выполнена. Эту вкладку можно закрыть.",
        "mcp.oauth_failed": "Не удалось выполнить авторизацию.",
        "mcp.catalog_entry_missing": "В каталоге нет MCP-сервиса {id!r}.",
        "mcp.entry_admin_only": (
            "Этот сервис запускается как локальная команда, и добавить его может только администратор."
        ),
        "mcp.tool_not_available": (
            "Этот инструмент недоступен в этом разговоре. Вызывать можно только инструменты, "
            "перечисленные в промпте."
        ),
        "sandbox.command_blocked": "Ошибка: команда заблокирована защитой (опасный шаблон).",
        "sandbox.disabled_for_account": "Выполнение кода отключено для вашей учётной записи.",
        "sandbox.no_backend": "нет доступного бэкенда песочницы",
    },
}
# 本 fork 新增的后端消息暂无繁体译文：与 t() 的运行时回退一致先放英文原文，
# 让繁体表保持与英文同一套键（官方测试据此检查占位符）。
for _key, _value in _MESSAGES["en"].items():
    _MESSAGES["zh-tw"].setdefault(_key, _value)


_API_MESSAGE_KEYS: dict[str, str] = {
    value: key
    for key, value in _MESSAGES["en"].items()
    if key.startswith("api.")
}


# Typer reads command docstrings and parameter help lazily when it builds the
# Click command tree. Keep this small display-only catalog beside the existing
# CLI status messages so command names, option syntax and technical values stay
# in their source form.
_CLI_HELP_ZH: dict[str, str] = {
    "List supported setup providers and their defaults as JSON.": "以 JSON 列出支持的配置服务商及其默认值。",
    "Setup JSON file (see docs-for-user/AGENT_SETUP.md).": "配置 JSON 文件（参见 docs-for-user/AGENT_SETUP.md）。",
    "Validate without writing settings or contacting providers.": "仅验证，不写入设置或连接服务商。",
    "Apply LLM, embedding, search, and port configuration without prompts.": "无需交互提示，应用 LLM、嵌入、搜索和端口配置。",
    "List registered tools, capabilities, and plugin packages.": "列出已注册的工具、能力和插件包。",
    "Tool, capability, or plugin ID.": "工具、能力或插件 ID。",
    "Show details of a tool, capability, or plugin package.": "显示工具、能力或插件包详情。",
    "Show installed, catalog, approval, and compatibility state.": "显示安装、目录、审批和兼容性状态。",
    "Search official catalog metadata.": "搜索官方目录元数据。",
    "Search the vendored official plugin catalog.": "搜索随项目提供的官方插件目录。",
    "Installed or catalog plugin ID.": "已安装或目录中的插件 ID。",
    "Show full plugin package metadata.": "显示插件包的完整元数据。",
    "Installed plugin ID.": "已安装的插件 ID。",
    "Record an installed plugin package as enabled.": "将已安装的插件包标记为启用。",
    "Approve the exact permissions declared by an installed plugin.": "批准已安装插件明确声明的权限。",
    "Local reviewed wheel or reviewed catalog plugin ID.": "经审查的本地 wheel 文件或目录插件 ID。",
    "Expected artifact SHA-256.": "预期的文件 SHA-256。",
    "Catalog version to install, or latest stable version.": "要安装的目录版本或最新稳定版本。",
    "Allow an explicitly deprecated catalog version.": "允许安装明确标记为弃用的目录版本。",
    "Artifact download timeout in seconds.": "文件下载超时（秒）。",
    "Install a local or catalog-pinned wheel in an isolated environment.": "在隔离环境中安装本地或目录锁定版本的 wheel。",
    "Restore the previous managed plugin version.": "恢复上一个受管理插件版本。",
    "Remove a managed plugin, its environments, artifacts, and state.": "移除受管理插件及其环境、文件和状态。",
    "Record an installed plugin package as disabled.": "将已安装的插件包标记为禁用。",
    "Provider: openai-codex (OAuth login) | github-copilot (GitHub device login) | codebuddy (validate CodeBuddy SDK auth)": "服务商：openai-codex（OAuth 登录）| github-copilot（GitHub 设备登录）| codebuddy（验证 CodeBuddy SDK 认证）。",
    "List all books in the local workspace.": "列出本地工作区中的全部书籍。",
    "Inspect KB drift + log.md health for a book.": "检查书籍的知识库漂移和 log.md 健康状态。",
    "Re-snapshot KB fingerprints; clears the stale-page list.": "重新生成知识库指纹快照并清除过期页面列表。",
    "Enter interactive chat REPL. Use `deeptutor run` for single-turn execution.": "进入交互式聊天 REPL。单轮执行请使用 `deeptutor run`。",
    "Show current configuration.": "显示当前配置。",
    "Check whether DeepTutor is ready to start a session.": "检查 DeepTutor 是否已准备好启动会话。",
    "Create or update data/user/settings for this workspace.": "为此工作区创建或更新 data/user/settings。",
    "List all knowledge bases.": "列出全部知识库。",
    "Show details of a knowledge base.": "显示知识库详情。",
    "Set the default knowledge base.": "设置默认知识库。",
    "Initialize a new knowledge base from documents.": "从文档初始化新知识库。",
    "Connect an existing ZIM archive without copying or indexing it.": "连接现有 ZIM 归档，不复制或建立索引。",
    "Add documents to an existing knowledge base.": "向现有知识库添加文档。",
    "Delete a knowledge base.": "删除知识库。",
    "Search a knowledge base.": "搜索知识库。",
    "Add a GitHub repo as a Markdown document source for a KB.": "将 GitHub 仓库添加为知识库的 Markdown 文档来源。",
    "Remove a GitHub source from a KB.": "从知识库移除 GitHub 来源。",
    "Add a documentation site URL as a source for a KB.": "将文档站点 URL 添加为知识库来源。",
    "Remove a web source from a KB.": "从知识库移除 Web 来源。",
    "List GitHub and web sources for a KB.": "列出知识库的 GitHub 和 Web 来源。",
    "Immediately sync all GitHub and web sources for a KB.": "立即同步知识库的全部 GitHub 和 Web 来源。",
    "Run any capability in a single turn (agent-first entry point).": "单轮运行任意能力（智能体优先入口）。",
    "Launch backend + frontend together. Source installs default to production.": "同时启动后端和前端。源码安装默认使用生产模式。",
    "Stop a DeepTutor launcher started with ``--detach``.": "停止通过 `--detach` 启动的 DeepTutor launcher。",
    "Start the DeepTutor API server.": "启动 DeepTutor API 服务。",
    "Display memory document content.": "显示记忆文档内容。",
    "Clear memory (use 'all' for a full reset, or a surface name for L1 only).": "清除记忆（使用 `all` 完整重置，或使用 surface 名称仅清除 L1）。",
    "List notebooks.": "列出笔记本。",
    "Create a notebook.": "创建笔记本。",
    "Show a notebook and its records.": "显示笔记本及其记录。",
    "Delete a notebook record.": "删除笔记本记录。",
    "Add a markdown file as a record to a notebook.": "将 Markdown 文件作为记录添加到笔记本。",
    "Replace a notebook record's output with content from a markdown file.": "用 Markdown 文件内容替换笔记本记录输出。",
    "List all partners.": "列出全部伙伴。",
    "Start a partner.": "启动伙伴。",
    "Stop a running partner.": "停止正在运行的伙伴。",
    "Create a new partner configuration and start it.": "创建新的伙伴配置并启动。",
    "List all registered tools and capabilities.": "列出全部已注册工具和能力。",
    "Show details of a tool or capability.": "显示工具或能力详情。",
    "Authenticate or validate provider access.": "认证或验证服务商访问权限。",
    "Validate an existing GitHub Copilot auth session via a lightweight request.": "通过轻量请求验证现有 GitHub Copilot 认证会话。",
    "Validate CodeBuddy auth, starting an SDK login when needed.": "验证 CodeBuddy 认证，必要时启动 SDK 登录。",
    "List existing sessions.": "列出现有会话。",
    "Show a session and its persisted messages.": "显示会话及其已持久化消息。",
    "Enter the interactive chat REPL with an existing session.": "使用现有会话进入交互式聊天 REPL。",
    "Move a session to the recycle bin (soft delete, recoverable).": "将会话移入回收站（软删除，可恢复）。",
    "Rename a session.": "重命名会话。",
    "Search a skill hub.": "搜索技能 Hub。",
    "Install a skill from a hub into the local skill library.": "从 Hub 将技能安装到本地技能库。",
    "Publish a skill: interactively tag it (track + facets), then upload.\n\nPre-flights the package format, walks the required track (one-of) and\noptional facets — pre-filled from SKILL.md frontmatter — shows a summary\nfor confirmation, then publishes. ``--yes`` skips the prompts for CI.": "发布技能：交互式添加标签（track + facets）后上传。\n\n先检查包格式，再完成必选 track 和可选 facets（默认取自 SKILL.md frontmatter），\n显示摘要供确认后发布。`--yes` 可在 CI 中跳过提示。",
    "List local skills, including hub provenance.": "列出本地技能及其 Hub 来源。",
    "Remove a user-layer skill (builtin skills are read-only).": "移除用户层技能（内置技能为只读）。",
    "Show the active content workspace.": "显示当前内容工作区。",
    "Use FOLDER as the active content workspace.": "将 FOLDER 设为当前内容工作区。",
    "Return to DeepTutor's default content workspace.": "恢复到 DeepTutor 默认内容工作区。",
    "Book id.": "Book ID。",
    "Resume an existing session.": "继续现有会话。",
    "Registered workspace id; omit for default.": "已注册的工作区 ID；省略则使用默认值。",
    "Pre-enable tool(s).": "预先启用工具。",
    "Initial capability.": "初始能力。",
    "Pre-attach knowledge base(s).": "预先挂载知识库。",
    "Notebook references.": "笔记本引用。",
    "Referenced session ids.": "引用的会话 ID。",
    "Response language.": "响应语言。",
    "Initial config key=value.": "初始配置 key=value。",
    "Initial config as JSON.": "初始 JSON 配置。",
    "Optional diagnostic target; use 'runtime' for v2 coordination/storage.": "可选诊断目标；使用 `runtime` 检查 v2 协调/存储。",
    "Send a small request to the configured model provider.": "向已配置的模型服务商发送小请求。",
    "Output format: rich | json.": "输出格式：rich | json。",
    "Initialize for CLI-only use.": "仅为 CLI 使用进行初始化。",
    "Runtime workspace root.": "运行时工作区根目录。",
    "Knowledge base name.": "知识库名称。",
    "New KB name.": "新知识库名称。",
    "Document paths.": "文档路径。",
    "Directory of documents.": "文档目录。",
    "kiwix-serve base URL.": "kiwix-serve 基础 URL。",
    "One ZIM name served by Kiwix.": "Kiwix 提供的一个 ZIM 名称。",
    "KB name.": "知识库名称。",
    "Document paths to add.": "要添加的文档路径。",
    "Skip confirmation.": "跳过确认。",
    "Search query.": "搜索查询。",
    "Search mode.": "搜索模式。",
    "GitHub repo as owner/name or URL.": "GitHub 仓库，格式为 owner/name 或 URL。",
    "Branch to track.": "要跟踪的分支。",
    "Subdirectory prefix (e.g. docs/).": "子目录前缀（例如 docs/）。",
    "File glob pattern.": "文件 glob 模式。",
    "Source ID to remove.": "要移除的来源 ID。",
    "Documentation site base URL.": "文档站点基础 URL。",
    "Crawl depth.": "抓取深度。",
    "Max pages to crawl.": "最多抓取页面数。",
    "Capability name (e.g. chat, deep_solve, deep_question, deep_research, visualize, math_animator, mastery_path).": "能力名称（例如 chat、deep_solve、deep_question、deep_research、visualize、math_animator、mastery_path）。",
    "Message to send.": "要发送的消息。",
    "Existing session id.": "现有会话 ID。",
    "Enabled tool(s).": "已启用工具。",
    "Knowledge base name.": "知识库名称。",
    "Capability config key=value.": "能力配置 key=value。",
    "Capability config as JSON.": "能力 JSON 配置。",
    "Use the Next.js development server for frontend work.": "使用 Next.js 开发服务器进行前端开发。",
    "Run outside the current console; stop later with `deeptutor stop`.": "在当前控制台之外运行；之后使用 `deeptutor stop` 停止。",
    "Open the frontend automatically after startup.": "启动后自动打开前端。",
    "Bind address.": "绑定地址。",
    "Port number.": "端口号。",
    "Enable auto-reload for development.": "启用开发自动重载。",
    "What to show: 'L3' (all four global docs), 'L2' (all seven surface docs), or a single doc name (e.g. 'profile', 'chat').": "要显示的内容：`L3`（四个全局文档）、`L2`（七个 surface 文档）或单个文档名称（例如 `profile`、`chat`）。",
    "What to clear: 'all' (entire memory), 'trace' (all L1 trace), or a surface name to clear that surface's L1.": "要清除的内容：`all`（全部记忆）、`trace`（全部 L1 轨迹）或某个 surface 名称对应的 L1。",
    "Notebook name.": "笔记本名称。",
    "Notebook description.": "笔记本描述。",
    "Notebook id.": "笔记本 ID。",
    "Record id.": "记录 ID。",
    "Path to the markdown file.": "Markdown 文件路径。",
    "Record title (defaults to filename).": "记录标题（默认使用文件名）。",
    "Record type: chat, question, research, solve.": "记录类型：chat、question、research、solve。",
    "Partner ID to start.": "要启动的伙伴 ID。",
    "Partner ID to stop.": "要停止的伙伴 ID。",
    "Partner ID.": "伙伴 ID。",
    "Display name.": "显示名称。",
    "Soul markdown (the persona).": "Soul Markdown（角色设定）。",
    "Model override.": "模型覆盖值。",
    "Tool or capability name.": "工具或能力名称。",
    "Provider: openai-codex (OAuth login) | github-copilot (validate existing Copilot auth) | codebuddy (validate CodeBuddy SDK auth)": "服务商：openai-codex（OAuth 登录）| github-copilot（验证现有 Copilot 认证）| codebuddy（验证 CodeBuddy SDK 认证）。",
    "Maximum sessions to show.": "最多显示的会话数。",
    "Session id.": "会话 ID。",
    "New session title.": "新会话标题。",
    "Natural-language search query.": "自然语言搜索查询。",
    "Hub to search (default from settings).": "要搜索的 Hub（默认取自设置）。",
    "Max results.": "最多结果数。",
    "Skill ref: <hub>:[<owner>/]<slug>[@version].": "技能引用：<hub>:[<owner>/]<slug>[@version]。",
    "Install under a different local skill name.": "使用其他本地技能名称安装。",
    "Overwrite an existing skill with the same name.": "覆盖同名现有技能。",
    "Install even when the hub flags the package as suspicious.": "即使 Hub 将包标记为可疑，也继续安装。",
    "Target hub (default from settings).": "目标 Hub（默认取自设置）。",
    "Skill directory containing SKILL.md.": "包含 SKILL.md 的技能目录。",
    "semver to publish; overrides SKILL.md `version:`.": "要发布的 semver；覆盖 SKILL.md 中的 `version:`。",
    "Override slug (default: SKILL.md slug/name).": "覆盖 slug（默认使用 SKILL.md 的 slug/name）。",
    "Track (skips the track prompt when set).": "Track（设置后跳过 track 提示）。",
    "Publish token; else env / `deeptutor skills login`.": "发布令牌；否则使用环境变量或 `deeptutor skills login`。",
    "Non-interactive: take classification from SKILL.md/flags as-is (CI).": "非交互模式：直接使用 SKILL.md/参数中的分类（CI）。",
    "Skill name to remove.": "要移除的技能名称。",
}


# A few skill commands predate the locale pass and keep Chinese source copy.
# Keep their English display baseline here so the source module need not change.
_CLI_HELP_EN: dict[str, str] = {
    "浏览器授权登录到 skill hub，令牌保存在本地供 publish / update 使用。": (
        "Authenticate with the skill hub in a browser; save the token locally for publish / update."
    ),
    "登录方式：github | google（不填则在终端询问）。": (
        "Login method: github | google (prompt in the terminal when omitted)."
    ),
    "不自动打开浏览器，只打印授权链接。": "Do not open a browser; print the authorization URL only.",
    "清除本地保存的某个 hub 登录令牌。": "Clear the locally stored login token for a hub.",
    "新版本的 skill 目录（升级新版本时用；回退不需要）。": (
        "Skill directory for a new version (needed for upgrade; not for rollback)."
    ),
    "维护已发布技能：列出我的技能 → 选一个 → 回退旧版本，或发布新版本。\n\n"
    "升级新版本时，打标环节默认沿用该技能当前的 track 与各维度标签；回退则\n"
    "把 ``latest`` 指针指回某个更旧的已发布版本，不新建版本。\n": (
        "Manage published skills: list mine, choose one, then roll back or publish a new version.\n\n"
        "When upgrading, reuse the skill's current track and facet labels by default; rollback "
        "moves the ``latest`` pointer to an older published version without creating a new one.\n"
    ),
}
for _key, _value in _MESSAGES["en"].items():
    if _key.startswith("cli.") and isinstance(_value, str):
        _zh_value = _MESSAGES["zh"].get(_key)
        if isinstance(_zh_value, str):
            _CLI_HELP_ZH.setdefault(_value, _zh_value)
            _CLI_HELP_EN.setdefault(_zh_value, _value)

_CLI_HELP_EN.update({value: key for key, value in _CLI_HELP_ZH.items()})


def _localize_cli_value(value: str, language: str) -> str:
    catalog = _CLI_HELP_ZH if language == "zh" else _CLI_HELP_EN
    localized = catalog.get(value)
    if localized is None:
        trimmed = value.rstrip("\n")
        localized = catalog.get(trimmed)
        if localized is not None:
            return localized + value[len(trimmed) :]
        return value
    return localized


def localize_cli_text(value: str | None, *, language: str | None = None) -> str | None:
    """Render registered Typer display text for the requested language."""
    if value is None:
        return None
    lang = _parse_language(language) if language else current_language()
    return _localize_cli_value(value, lang)


_CLI_HELP_BASELINES: dict[tuple[int, str], tuple[Any, str | None]] = {}


def _cli_baseline(obj: Any, attribute: str) -> str | None:
    key = (id(obj), attribute)
    cached = _CLI_HELP_BASELINES.get(key)
    if cached is None or cached[0] is not obj:
        value = getattr(obj, attribute, None)
        cached = (obj, value if isinstance(value, str) else None)
        _CLI_HELP_BASELINES[key] = cached
    return cached[1]


def localize_typer_help(app: Any, *, language: str | None = None) -> None:
    """Render every registered Typer help value without losing its source baseline."""
    lang = _parse_language(language) if language else current_language()

    def localize_callback(callback: Any) -> None:
        if callback is None or not callable(callback):
            return
        baseline = _cli_baseline(callback, "__doc__")
        if baseline is not None:
            callback.__doc__ = _localize_cli_value(baseline, lang)
        for parameter in inspect.signature(callback).parameters.values():
            default = parameter.default
            if hasattr(default, "help"):
                baseline = _cli_baseline(default, "help")
                if baseline is not None:
                    default.help = _localize_cli_value(baseline, lang)

    def visit(current: Any) -> None:
        info = getattr(current, "info", None)
        if info is not None:
            baseline = _cli_baseline(info, "help")
            if baseline is not None:
                info.help = _localize_cli_value(baseline, lang)
        callback_info = getattr(current, "registered_callback", None)
        localize_callback(getattr(callback_info, "callback", None))
        for command in getattr(current, "registered_commands", ()):  # Typer CommandInfo
            baseline = _cli_baseline(command, "help")
            if baseline is not None:
                command.help = _localize_cli_value(baseline, lang)
            baseline = _cli_baseline(command, "short_help")
            if baseline is not None:
                command.short_help = _localize_cli_value(baseline, lang)
            localize_callback(getattr(command, "callback", None))
        for group in getattr(current, "registered_groups", ()):
            child = getattr(group, "typer_instance", None)
            if child is not None:
                visit(child)

    visit(app)


def localize_message(message: Any, *, language: str | None = None) -> Any:
    """Translate known fixed API messages while preserving dynamic details."""
    if not isinstance(message, str):
        return message
    key = _API_MESSAGE_KEYS.get(message)
    if key:
        return t(key, message, language=language)
    dynamic_patterns = (
        (r"Invalid capture status: (.+)", "api.invalid_capture_status", "status"),
        (r"Invalid proposal: (.+)", "api.invalid_proposal", "error"),
        (r"Device (.+) not found\.", "api.device_not_found", "device_id"),
        (r"unknown surface (.+)", "api.unknown_memory_surface", "surface"),
        (r"unknown L3 slot (.+)", "api.unknown_memory_l3_slot", "slot"),
    )
    for pattern, message_key, argument in dynamic_patterns:
        match = re.fullmatch(pattern, message)
        if match:
            return t(message_key, message, language=language, **{argument: match.group(1)})
    return message


def current_language(default: str = "en") -> str:
    try:
        from deeptutor.services.settings.interface_settings import get_ui_language

        return _parse_language(get_ui_language(default=default))
    except Exception:
        return _parse_language(default)


def t(key: str, default: str = "", *, language: str | None = None, **kwargs: Any) -> str:
    lang = _parse_language(language) if language else current_language()
    text = _MESSAGES.get(lang, {}).get(key) or _MESSAGES["en"].get(key) or default
    if kwargs:
        try:
            return text.format(**kwargs)
        except (KeyError, IndexError, ValueError):
            return text
    return text


__all__ = [
    "current_language",
    "localize_cli_text",
    "localize_message",
    "localize_typer_help",
    "t",
]
