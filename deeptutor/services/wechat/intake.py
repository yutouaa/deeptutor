"""微信图片收进来：下载解密、缩小、统一成 JPEG，再交给学生聊天回合。

手机拍的作业照 3 到 8 MB、4000 像素宽，模型看 1600 像素就够清楚，而请求体大小和套餐消耗
都跟着图片走。所以和网页一样（``web/features/student-shell/image-compress.ts``）：长边最多 1600，
JPEG 质量 0.82。装了 Pillow 就缩小；没装的话，不大于 1.5 MB 的常见格式原样放行，其余拒绝。
"""

from __future__ import annotations

import asyncio
import io
import logging
from typing import Any

from .ilink import ILinkClient, ILinkError, sniff_image_mime
from .turns import TurnImage

logger = logging.getLogger(__name__)

#: 从微信下载一张图最多允许多大（密文，字节）。
MAX_DOWNLOAD_BYTES = 12 * 1024 * 1024
MAX_EDGE = 1600
JPEG_QUALITY = 82
#: 没有 Pillow 时原样放行的上限。
PASS_THROUGH_BYTES = 1_500_000
#: 解码后的像素数上限，防「解压炸弹」。
MAX_PIXELS = 40_000_000


class UnreadableImage(ValueError):
    """这张图读不出来（损坏、太大、不是图片）。"""


def prepare_image(data: bytes, *, index: int = 1) -> TurnImage:
    """缩小并转成 JPEG；读不出来抛 ``UnreadableImage``。"""
    mime = sniff_image_mime(data)
    if mime is None:
        raise UnreadableImage("not an image")
    try:
        from PIL import Image, ImageOps
    except ImportError:
        if len(data) > PASS_THROUGH_BYTES or mime not in {"image/jpeg", "image/png", "image/webp"}:
            raise UnreadableImage("cannot resize without Pillow") from None
        extension = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}[mime]
        return TurnImage(data=data, mime=mime, filename=f"wechat-{index}.{extension}")

    try:
        with Image.open(io.BytesIO(data)) as opened:
            if opened.width * opened.height > MAX_PIXELS:
                raise UnreadableImage("image too large")
            image = ImageOps.exif_transpose(opened)  # 手机照片的拍摄方向
            image.load()
            if image.mode in {"RGBA", "LA"} or (image.mode == "P" and "transparency" in image.info):
                flat = Image.new("RGB", image.size, (255, 255, 255))
                flat.paste(image.convert("RGBA"), mask=image.convert("RGBA").getchannel("A"))
                image = flat
            elif image.mode != "RGB":
                image = image.convert("RGB")
            image.thumbnail((MAX_EDGE, MAX_EDGE), Image.Resampling.LANCZOS)
            buffer = io.BytesIO()
            image.save(buffer, format="JPEG", quality=JPEG_QUALITY, optimize=True)
    except UnreadableImage:
        raise
    except Exception as exc:  # Pillow 对坏文件会抛各种异常
        raise UnreadableImage("cannot decode image") from exc
    return TurnImage(data=buffer.getvalue(), mime="image/jpeg", filename=f"wechat-{index}.jpg")


async def collect_images(
    client: ILinkClient, image_items: list[dict[str, Any]], *, limit: int
) -> tuple[list[TurnImage], int, int]:
    """下载并准备消息里的图片。返回 ``(图片, 因为超过张数被略过的张数, 读失败的张数)``。

    单张失败不影响其他几张；失败的原因只写进日志（不含地址和密钥）。
    """
    images: list[TurnImage] = []
    failed = 0
    for position, item in enumerate(image_items[:limit], start=1):
        try:
            plain = await client.download_image(item, max_bytes=MAX_DOWNLOAD_BYTES)
            images.append(await asyncio.to_thread(prepare_image, plain, index=position))
        except ILinkError as exc:
            logger.info("wechat image %d not downloaded: %s", position, exc.code)
            failed += 1
        except UnreadableImage as exc:
            logger.info("wechat image %d not usable: %s", position, exc)
            failed += 1
    return images, max(0, len(image_items) - limit), failed
