"""微信图片收进来：缩小、转格式、方向、坏图和太大的图。"""

from __future__ import annotations

import io

from PIL import Image
import pytest

from deeptutor.services.wechat import intake
from deeptutor.services.wechat.ilink import ILinkClient
from deeptutor.services.wechat.intake import UnreadableImage, collect_images, prepare_image
from tests.services.wechat.fake_ilink import FakeILink


def picture(size=(3000, 2000), mode="RGB", fmt="PNG", color=(200, 30, 30)) -> bytes:
    image = Image.new(mode, size, color)
    buffer = io.BytesIO()
    image.save(buffer, format=fmt)
    return buffer.getvalue()


def test_a_big_photo_is_shrunk_to_a_jpeg_within_the_edge_limit():
    ready = prepare_image(picture((4000, 3000)))
    assert ready.mime == "image/jpeg" and ready.filename == "wechat-1.jpg"
    with Image.open(io.BytesIO(ready.data)) as result:
        assert result.format == "JPEG"
        assert max(result.size) == intake.MAX_EDGE
        assert result.size == (1600, 1200)


def test_a_small_picture_keeps_its_size():
    ready = prepare_image(picture((300, 200)))
    with Image.open(io.BytesIO(ready.data)) as result:
        assert result.size == (300, 200)


def test_transparency_goes_onto_white_not_black():
    ready = prepare_image(picture((50, 50), mode="RGBA", color=(0, 0, 0, 0)))
    with Image.open(io.BytesIO(ready.data)) as result:
        assert result.getpixel((10, 10)) == pytest.approx((255, 255, 255), abs=3)


def test_the_phone_rotation_is_applied():
    image = Image.new("RGB", (400, 200), (10, 120, 10))
    exif = Image.Exif()
    exif[0x0112] = 6  # 顺时针转 90 度才是正的
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", exif=exif)
    ready = prepare_image(buffer.getvalue())
    with Image.open(io.BytesIO(ready.data)) as result:
        assert result.size == (200, 400)


def test_a_gif_becomes_its_first_frame():
    ready = prepare_image(picture((64, 64), mode="P", fmt="GIF", color=5))
    assert ready.mime == "image/jpeg"


def test_files_that_are_not_pictures_are_refused():
    with pytest.raises(UnreadableImage):
        prepare_image(b"not an image at all")
    with pytest.raises(UnreadableImage):
        prepare_image(b"\xff\xd8\xff\xe0" + b"broken" * 20)  # 认得出是 JPEG 开头，但解不开


def test_a_picture_with_an_absurd_pixel_count_is_refused(monkeypatch):
    monkeypatch.setattr(intake, "MAX_PIXELS", 1000)
    with pytest.raises(UnreadableImage):
        prepare_image(picture((100, 100)))


def test_without_pillow_small_common_formats_pass_and_big_ones_do_not(monkeypatch):
    import builtins

    real_import = builtins.__import__

    def refuse_pil(name, *args, **kwargs):
        if name == "PIL" or name.startswith("PIL."):
            raise ImportError("no Pillow here")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", refuse_pil)
    small = picture((100, 100), fmt="PNG")
    ready = prepare_image(small)
    assert ready.data == small and ready.mime == "image/png" and ready.filename.endswith(".png")
    monkeypatch.setattr(intake, "PASS_THROUGH_BYTES", 10)
    with pytest.raises(UnreadableImage):
        prepare_image(small)


@pytest.mark.asyncio
async def test_collect_downloads_decrypts_and_prepares_each_picture():
    fake = FakeILink()
    client = ILinkClient(http=fake.client(), send_retry_delays_s=(0, 0))
    items = [fake.add_image(picture((2400, 1800))), fake.add_image(picture((100, 100)))]
    images, skipped, failed = await collect_images(client, items, limit=4)
    assert (len(images), skipped, failed) == (2, 0, 0)
    assert [i.filename for i in images] == ["wechat-1.jpg", "wechat-2.jpg"]


@pytest.mark.asyncio
async def test_pictures_beyond_the_limit_are_counted_and_broken_ones_do_not_stop_the_rest():
    fake = FakeILink()
    client = ILinkClient(http=fake.client(), send_retry_delays_s=(0, 0))
    broken = fake.add_image(b"definitely not a picture")
    good = fake.add_image(picture((100, 100)))
    extra = fake.add_image(picture((100, 100)))
    images, skipped, failed = await collect_images(client, [broken, good, extra], limit=2)
    assert (len(images), skipped, failed) == (1, 1, 1)
