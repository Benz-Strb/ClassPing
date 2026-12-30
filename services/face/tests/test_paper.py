import cv2
import numpy as np
import pytest

from app.paper import find_paper, trim

WOOD = (70, 95, 125)


def photo(cover, background=WOOD, size=(2000, 1500), tilt=4):
    """กระดาษ A4 มีตัวหนังสือ สูง cover ของรูป วางเอียงนิดหน่อยกลางรูป"""
    height, width = size
    image = np.full((height, width, 3), background, np.uint8)
    tall = round(height * cover)
    wide = round(tall / 1.414)
    sheet = np.full((tall, wide, 3), 245, np.uint8)
    line = max(4, tall // 60)
    for y in range(line * 4, tall - line * 4, line * 3):
        cv2.rectangle(sheet, (wide // 8, y), (wide * 7 // 8, y + line // 2), (40, 40, 40), -1)
    turn = cv2.getRotationMatrix2D((wide / 2, tall / 2), tilt, 1)
    turn[:, 2] += (width / 2 - wide / 2, height / 2 - tall / 2)
    mask = cv2.warpAffine(np.full((tall, wide), 255, np.uint8), turn, (width, height))
    sheet = cv2.warpAffine(sheet, turn, (width, height))
    image[mask > 0] = sheet[mask > 0]
    return image, cv2.boundingRect(mask)


@pytest.mark.parametrize('cover', [0.85, 0.6, 0.4, 0.2])
@pytest.mark.parametrize('background', [WOOD, (30, 30, 30), (150, 150, 150)])
def test_finds_the_paper_and_keeps_all_of_it(cover, background):
    image, (x, y, w, h) = photo(cover, background)
    left, top, width, height = find_paper(image)
    slack = 0.03 * max(w, h) + 4
    for found, real in [(left, x), (top, y), (left + width, x + w), (top + height, y + h)]:
        assert abs(found - real) <= slack
    cut = trim(image)[0]
    assert w <= cut.shape[1] <= w * 1.15 and h <= cut.shape[0] <= h * 1.15


def test_scans_screenshots_and_plain_pictures_are_left_alone():
    page, _ = photo(1.0, tilt=0, size=(1400, 990))
    table = page.copy()
    cv2.rectangle(table, (200, 500), (790, 900), (0, 0, 0), 3)
    blank = np.full((800, 600, 3), 200, np.uint8)
    noise = np.random.default_rng(1).integers(0, 255, (900, 700, 3), np.uint8)
    for image in [page, table, blank, noise, np.zeros((20, 20, 3), np.uint8)]:
        assert find_paper(image) is None
        assert trim(image)[0] is image
        assert not trim(image)[1]


def screenshot(background):
    """หน้าเว็บที่มีกล่องขาวกลางจอ ชื่อกับเลขนักศึกษาอยู่นอกกล่อง"""
    screen = np.full((2400, 1080, 3), background, np.uint8)
    cv2.putText(screen, '65000001', (80, 400), cv2.FONT_HERSHEY_SIMPLEX, 3, (30, 30, 30), 6)
    cv2.rectangle(screen, (90, 700), (990, 1500), (255, 255, 255), -1)
    for y in range(780, 1450, 60):
        cv2.rectangle(screen, (140, y), (900, y + 18), (60, 60, 60), -1)
    done, data = cv2.imencode('.jpg', screen, [cv2.IMWRITE_JPEG_QUALITY, 80])
    assert done
    return cv2.imdecode(data, 1)


@pytest.mark.parametrize('background', [(240, 240, 240), (200, 200, 200), (60, 40, 30), (220, 170, 90)])
def test_white_box_on_a_screenshot_is_not_paper(background):
    image = screenshot(background)
    assert trim(image)[0] is image
    assert not trim(image)[1]


def test_straight_photo_with_uneven_light_is_still_paper():
    image, (*_, height) = photo(0.4, tilt=0)
    light = np.linspace(1, 0.75, image.shape[1])[None, :, None]
    grain = np.random.default_rng(2).normal(0, 5, image.shape)
    image = (image * light + grain).clip(0, 255).astype(np.uint8)
    assert trim(image)[1]
    assert trim(image)[0].shape[0] <= height * 1.15


def on_table(shape, color, table=(120, 130, 140)):
    image = np.full((2000, 1500, 3), table, np.uint8)
    points = {
        'box': [(400, 600), (1080, 560), (1120, 1400), (440, 1440)],
        'triangle': [(750, 500), (1200, 1400), (300, 1400)],
        'slanted': [(700, 500), (1300, 500), (800, 1400), (200, 1400)],
    }
    if shape == 'circle':
        cv2.circle(image, (750, 1000), 450, color, -1)
    else:
        cv2.fillPoly(image, [np.array(points[shape])], color)
    return image


@pytest.mark.parametrize('shape, color, table', [
    ('box', (200, 140, 60), (120, 130, 140)),  # สมุดปกสี
    ('box', (25, 25, 25), (200, 205, 210)),  # มือถือจอดำบนโต๊ะสว่าง
    ('box', (120, 230, 250), (120, 130, 140)),  # สมุดเหลืองสว่าง
    ('box', (90, 90, 90), (200, 120, 60)),  # ของสีเทาบนผ้าสีสด
    ('circle', (250, 250, 250), (120, 130, 140)),  # จาน
    ('triangle', (250, 250, 250), (120, 130, 140)),
    ('slanted', (250, 250, 250), (120, 130, 140)),
])
def test_other_things_on_the_table_are_not_paper(shape, color, table):
    assert find_paper(on_table(shape, color, table)) is None


def test_white_paper_is_found_on_a_white_table():
    # แสงไล่จนกระดาษฝั่งมืดเท่ากับโต๊ะฝั่งสว่าง
    image, (_, _, w, h) = photo(0.4, (222, 226, 228))
    image = (image * np.linspace(1, 0.75, 1500)[None, :, None]).astype(np.uint8)
    _, _, width, height = find_paper(image)
    assert abs(width - w) < 0.05 * h and abs(height - h) < 0.05 * h


@pytest.mark.parametrize('cover, table, tilt, across, down, floor', [
    (0.8, (204, 193, 189), 2.6, 0.87, 0.72, 910),
    (0.6, (191, 215, 207), 3.8, 0.8, 0.86, 784),
    (0.6, (207, 205, 216), -4.4, 0.7, 0.78, 891),
    (0.3, (183, 187, 147), 2.4, 0.93, 0.69, 846),
])
def test_uneven_light_and_dark_floor_beside_a_light_table(cover, table, tilt, across, down, floor):
    image, (x, y, w, h) = photo(cover, table, size=(1333, 1000), tilt=tilt)
    image = image * np.linspace(1, across, 1000)[None, :, None] * np.linspace(1, down, 1333)[:, None, None]
    if x + w < floor - 30:
        image[:, floor:] = (40, 42, 45)
    image += np.random.default_rng(4).normal(0, 4, image.shape)
    found = find_paper(image.clip(0, 255).astype(np.uint8))
    assert np.allclose(found, (x, y, w, h), atol=0.05 * h)


def test_note_sticking_out_from_under_the_paper_is_left_out():
    image, (x, y, w, h) = photo(0.5)
    table = (image == WOOD).all(2)
    with_note = image.copy()
    cv2.rectangle(with_note, (x + w - 60, y + h // 4), (x + w + 140, y + h * 3 // 4), (200, 205, 210), -1)
    image[table] = with_note[table]
    assert np.allclose(find_paper(image), (x, y, w, h), atol=0.03 * h)


def test_far_only_when_the_paper_is_small_in_the_photo():
    assert trim(photo(0.3)[0])[1]
    assert not trim(photo(0.75)[0])[1]


def test_sideways_photo_is_measured_along_the_long_side():
    for cover, far in [(0.3, True), (0.75, False)]:
        assert trim(cv2.rotate(photo(cover)[0], cv2.ROTATE_90_CLOCKWISE))[1] is far
