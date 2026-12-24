import io

import pytest
from PIL import Image

from app.documents import document_frames
from app.errors import FaceError
from app.images import MAX_PIXELS, decode_image

# EXIF Orientation 6 = กล้องถือแนวตั้ง ต้องหมุน 90° ถึงจะตรง
ROTATE_90 = 6


def test_decode_applies_exif_orientation():
    # มือถือส่ง JPEG จากกล้องมาตรงๆ ได้ service หมุนตาม EXIF ให้เอง
    # ถ้าแอปหมุนพิกเซลเองต้องลบ EXIF ด้วย ไม่งั้นจะโดนหมุนซ้ำ
    exif = Image.Exif()
    exif[0x0112] = ROTATE_90
    buffer = io.BytesIO()
    Image.new("RGB", (200, 100), "white").save(buffer, "JPEG", exif=exif)

    image = decode_image(buffer.getvalue(), 5 * 1024 * 1024)

    assert image.shape[:2] == (200, 100)


def encoded(size, fmt, **kwargs):
    buffer = io.BytesIO()
    Image.new("RGB", size, "white").save(buffer, fmt, **kwargs)
    return buffer.getvalue()


def test_mpo_from_phone_reads_first_picture():
    second = Image.new("RGB", (300, 150), "black")
    data = encoded((300, 200), "MPO", save_all=True, append_images=[second])
    assert Image.open(io.BytesIO(data)).format == "MPO"
    image = decode_image(data, 5 * 1024 * 1024)
    assert image.shape[:2] == (200, 300)
    assert image.mean() > 250


def test_large_phone_photo_is_a_valid_document_but_not_a_face_frame():
    data = encoded((5712, 4284), "JPEG")
    assert next(document_frames(data)).shape[:2] == (4284, 5712)
    with pytest.raises(FaceError) as error:
        decode_image(data, 25 * 1024 * 1024)
    assert error.value.status == 413


def test_document_still_has_a_pixel_limit():
    with pytest.raises(FaceError) as error:
        next(document_frames(encoded((10_000, 6_000), "PNG")))
    assert error.value.status == 413


@pytest.mark.parametrize("size", [(3024, 4032), (595, 842), (100, 100), (6000, 8000)])
def test_pdf_page_made_from_a_photo_is_scaled_to_fit(size):
    frame = next(document_frames(encoded(size, "PDF")))
    height, width = frame.shape[:2]
    assert height * width <= MAX_PIXELS
    assert abs(width / height - size[0] / size[1]) < 0.02
    if size == (595, 842):
        assert (width, height) == (1190, 1684)


def test_pdf_with_absurd_page_size_is_rejected():
    with pytest.raises(FaceError) as error:
        next(document_frames(encoded((20_000, 10), "PDF")))
    assert error.value.status == 413
