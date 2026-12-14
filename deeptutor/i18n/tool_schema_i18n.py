"""工具参数说明的本地化：实现已移到 ``deeptutor.core.tool_schema_i18n``。

``core`` 里的 ``BaseTool.get_prompt_hints`` 要用它，而 ``core`` 不能导入 ``deeptutor.i18n``
（导入包会带进 ``metadata_i18n``、``status_i18n``，使 core 与领域层之间形成依赖环），
所以实现放在 core，这里保留旧的导入路径。
"""

from deeptutor.core.tool_schema_i18n import localize_openai_schema

__all__ = ["localize_openai_schema"]
