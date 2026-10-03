"""The ``view_figure`` tool: read one stored figure through a vision model.

Kept in its own module so :mod:`deeptutor.capabilities.reading.tools` stays under
the repository's file-size limit. Behaviour is unchanged from when it lived
beside the other reading tools; ``tools`` re-exports the class.
"""

from __future__ import annotations

import asyncio
from typing import Any

from deeptutor.capabilities.reading._tool_base import _guard, _ReadingToolBase
from deeptutor.core.tool_protocol import ToolDefinition, ToolParameter, ToolResult
from deeptutor.services.prompt.language import localized_prompt

# A missing-name failure lists the figures the model could have asked for, capped
# so a media-heavy material does not answer one typo with a wall of file names.
_FIGURE_NAME_LIST_LIMIT = 20

_FIGURE_SYSTEM_PROMPT_EN = (
    "You describe figures for a reader who cannot see them. You state only "
    "what is visibly present and you never guess at intent."
)
_FIGURE_SYSTEM_PROMPT_ZH = "你要为看不到图示的读者描述图示。只说明可见内容，不猜测意图。"

_DEFAULT_FIGURE_QUESTION_EN = (
    "Describe this image completely: the text in it, any formulas, and the "
    "structure and labelling of any figure."
)
_DEFAULT_FIGURE_QUESTION_ZH = "请完整描述这张图片：其中的文字、公式，以及图示的结构和标注。"


class ViewFigureTool(_ReadingToolBase):
    """Look at one stored figure through a vision model, as text.

    The chat turn only carries the images on the page the user has open, so any
    other figure is invisible to a text model. This tool closes that gap by
    resolving the named image on disk, asking a vision model about it, and
    returning the *text* — the only channel a tool result has. The pixels go to
    the selected vision model; only its answer enters the reading turn.
    """

    name = "view_figure"

    def get_definition(self) -> ToolDefinition:
        return ToolDefinition(
            name=self.name,
            description=(
                "Look at the pixels of a single figure in the document the user "
                "is reading and answer a question about it. Use it when the body "
                "text and the image list's caption are not enough to tell what "
                "the figure actually shows; if the caption already answers, do "
                "not call it."
            ),
            parameters=[
                ToolParameter(
                    name="name",
                    type="string",
                    description=(
                        "The figure's file name, e.g. 'image-05.png', exactly as "
                        "it appears in the image list returned by read_material."
                    ),
                ),
                ToolParameter(
                    name="question",
                    type="string",
                    description=(
                        "What you want to know about the figure. If omitted, a "
                        "full description is produced."
                    ),
                    required=False,
                ),
            ],
        )

    @_guard
    async def execute(self, **kwargs: Any) -> ToolResult:
        import base64
        import mimetypes

        from deeptutor.services.llm.client import get_llm_client
        from deeptutor.services.rag.pipelines.llamaindex.config import image_description_limits
        from deeptutor.utils.document_images import MAX_IMAGE_BYTES

        material_id = self._material_id(kwargs)
        language = str(kwargs.get("_language") or "en")
        name = str(kwargs.get("name") or "").strip()
        if not name:
            return self._failure(
                localized_prompt(
                    language,
                    en="view_figure needs a figure name, e.g. 'image-05.png'.",
                    zh="view_figure 需要图示文件名，例如 'image-05.png'。",
                )
            )

        store = self._store()
        rows = await asyncio.to_thread(store.media_items, material_id)
        row = next((item for item in rows if str(item.get("name") or "") == name), None)
        if row is None:
            available = [str(item.get("name") or "") for item in rows]
            listed = ", ".join(available[:_FIGURE_NAME_LIST_LIMIT])
            if len(available) > _FIGURE_NAME_LIST_LIMIT:
                listed += f" … ({len(available)} images in total)"
            return self._failure(
                localized_prompt(
                    language,
                    en=f"No figure named “{name}” in this document. Available figures: {listed or 'none'}.",
                    zh=f"文档中没有名为“{name}”的图示。可用图示：{listed or '无'}。",
                )
            )

        caption = str(row.get("caption") or "").strip()
        locator = row.get("locator")
        manifest = await asyncio.to_thread(store.manifest, material_id)
        if type(locator) is not int or not 1 <= locator <= manifest.unit_count:
            return self._failure(
                localized_prompt(
                    language,
                    en=f"The image “{name}” has no valid document locator.",
                    zh=f"图示“{name}”没有有效的文档定位符。",
                )
            )
        source = {
            "type": "reading",
            "material_id": material_id,
            "material_revision": manifest.revision,
            "title": manifest.filename,
            "page": locator,
        }
        metadata = {
            "material_id": material_id,
            "material_revision": manifest.revision,
            "image": name,
            "locator": locator,
            "caption": caption,
        }
        path = await asyncio.to_thread(store.media_path, material_id, name)
        if path is None:
            return self._failure(
                localized_prompt(
                    language,
                    en=(
                        f"The image “{name}” on {manifest.unit} {locator} is missing on disk "
                        "and cannot be viewed."
                    ),
                    zh=f"{manifest.unit} {locator} 上的图示“{name}”在磁盘中缺失，无法查看。",
                )
            )
        size = await asyncio.to_thread(lambda: path.stat().st_size)
        if size > MAX_IMAGE_BYTES:
            return self._failure(
                localized_prompt(
                    language,
                    en=(
                        f"The image “{name}” is {size} bytes, over the {MAX_IMAGE_BYTES}-byte "
                        "limit for a single vision call, so it cannot be viewed."
                    ),
                    zh=(
                        f"图示“{name}”大小为 {size} 字节，超过单次视觉调用的 {MAX_IMAGE_BYTES} 字节限制，"
                        "无法查看。"
                    ),
                )
            )

        question = str(kwargs.get("question") or "").strip() or localized_prompt(
            language,
            en=_DEFAULT_FIGURE_QUESTION_EN,
            zh=_DEFAULT_FIGURE_QUESTION_ZH,
        )

        try:
            client = get_llm_client()
        except Exception:  # noqa: BLE001 - no client means no vision, not a crash
            client = None
        if client is None or not client.supports_multimodal_images():
            # Never answer with silence: hand back the caption if there is one,
            # and say plainly that the pixels were not read.
            content = localized_prompt(
                language,
                en=(
                    f"{manifest.unit} {locator}: Vision parsing is unavailable for this model, "
                    f"so “{name}” could not be read."
                ),
                zh=f"{manifest.unit} {locator}：当前模型无法进行视觉解析，因此无法读取“{name}”。",
            )
            if caption:
                content += localized_prompt(
                    language,
                    en=f"\nCaption on record: {caption}",
                    zh=f"\n记录中的图注：{caption}",
                )
            return ToolResult(
                content=content,
                sources=[source],
                metadata=metadata,
            )

        mime = str(row.get("mime") or "") or (
            mimetypes.guess_type(name)[0] or "application/octet-stream"
        )
        _, timeout_seconds = image_description_limits()
        data = await asyncio.to_thread(path.read_bytes)
        encoded = base64.b64encode(data).decode("ascii")
        text = await asyncio.wait_for(
            client.complete(
                question,
                system_prompt=localized_prompt(
                    language,
                    en=_FIGURE_SYSTEM_PROMPT_EN,
                    zh=_FIGURE_SYSTEM_PROMPT_ZH,
                ),
                image_data=encoded,
                image_mime_type=mime,
                image_filename=name,
            ),
            timeout=timeout_seconds,
        )
        answer = str(text or "").strip()
        if not answer:
            return self._failure(
                localized_prompt(
                    language,
                    en=(
                        f"The vision model returned nothing for “{name}”. The caption on "
                        f"record is: {caption or '(none)'}"
                    ),
                    zh=(
                        f"视觉模型没有返回“{name}”的结果。记录中的图注为："
                        f"{caption or '（无）'}"
                    ),
                )
            )
        return ToolResult(
            content=f"{manifest.unit} {locator} ({name}): {answer}",
            sources=[source],
            metadata=metadata,
        )
