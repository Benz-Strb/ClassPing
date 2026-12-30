"""หาแผ่นกระดาษในรูปถ่าย เพื่อตัดโต๊ะรอบ ๆ ออกก่อนอ่าน และบอกได้ว่าถ่ายไกลไป"""
import cv2
import numpy as np

# ย่อก่อนหา ใช้ราว 20 มิลลิวินาทีต่อรูป
SEARCH_SIDE = 640
MIN_AREA = 0.03
MARGIN = 0.02
# กระดาษกินไม่ถึงครึ่งรูป Typhoon เริ่มอ่านชื่อผิดแม้ตัดขอบแล้ว
FAR_FILL = 0.5

# หน่วยเป็นค่าสี LAB 0-255
MIN_CONTRAST = 7
MIN_BRIGHTER = 5
MAX_TINT = 22
# กล่องในภาพหน้าจอขอบตรงสนิท
SCREEN_STRAIGHT = 0.97
SCREEN_FLAT = 0.8


def _box(size: int) -> np.ndarray:
    return np.ones((size, size), np.uint8)


def _is_paper(flat: np.ndarray, hull: np.ndarray) -> bool:
    """กระดาษสีเกือบขาว สว่างกว่ารอบ ๆ และตัดกับพื้นครบทุกด้าน ไม่งั้นอาจเป็นตารางในหน้ากระดาษ"""
    height, width = flat.shape[:2]
    x, y, w, h = cv2.boundingRect(hull)
    mask = np.zeros((height, width), np.uint8)
    cv2.drawContours(mask, [hull], -1, 255, -1)
    core = cv2.erode(mask, _box(9)) > 0
    around = (cv2.dilate(mask, _box(21)) - cv2.dilate(mask, _box(7))) > 0
    if not core.any() or not around.any():
        return False
    inside = np.median(flat[core], 0)
    if np.hypot(inside[1] - 128, inside[2] - 128) > MAX_TINT:
        return False
    if inside[0] < np.median(flat[around], 0)[0] + MIN_BRIGHTER:
        return False

    edge = (mask - cv2.erode(mask, _box(15))) > 0
    rows, columns = np.mgrid[:height, :width]
    across, down = (columns - x) / w - 0.5, (rows - y) / h - 0.5
    sideways = np.abs(across) > np.abs(down)
    for side in (sideways & (across < 0), sideways & (across >= 0),
                 ~sideways & (down < 0), ~sideways & (down >= 0)):
        outer, inner = around & side, edge & side
        # ด้านที่ชิดขอบรูปไม่มีพื้นให้เทียบ
        if outer.sum() < 20 or not inner.any():
            continue
        gap = np.median(flat[inner], 0) - np.median(flat[outer], 0)
        if gap[0] < MIN_CONTRAST and np.hypot(gap[1], gap[2]) < MIN_CONTRAST:
            return False
    return True


def _is_screen(image: np.ndarray, box: tuple[float, float, float, float]) -> bool:
    """พื้นรอบกล่องเรียบสนิทแบบที่กล้องถ่ายไม่ได้ คือกล่องขาวในภาพหน้าจอ ตัดแล้วหัวเอกสารนอกกล่องจะหาย"""
    height, width = image.shape[:2]
    x, y, w, h = map(round, box)
    near, far = round(0.02 * max(width, height)), round(0.05 * max(width, height))
    strips = [image[max(0, y - far):max(0, y - near), x:x + w],
              image[y + h + near:y + h + far, x:x + w],
              image[y:y + h, max(0, x - far):max(0, x - near)],
              image[y:y + h, x + w + near:x + w + far]]
    same = [(strip[:, 1:] == strip[:, :-1]).all(2).ravel() for strip in strips if strip.shape[1] > 1]
    return bool(same) and np.concatenate(same).mean() > SCREEN_FLAT


def find_paper(image: np.ndarray) -> tuple[float, float, float, float] | None:
    """กรอบกระดาษ (x, y, กว้าง, สูง) ไม่แน่ใจคืน None เช่น ภาพสแกนหรือภาพหน้าจอที่เต็มภาพอยู่แล้ว"""
    scale = SEARCH_SIDE / max(image.shape[:2])
    if scale > 2:
        return None
    small = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    height, width = small.shape[:2]
    lab = cv2.cvtColor(cv2.GaussianBlur(small, (5, 5), 0), cv2.COLOR_BGR2LAB).astype(np.uint8)
    # ลบตัวหนังสือ เหลือแผ่นกระดาษเรียบ ๆ
    flat = cv2.morphologyEx(lab, cv2.MORPH_CLOSE, _box(15))
    light = flat[..., 0]
    bright = cv2.threshold(light, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]
    # โต๊ะสีใกล้กระดาษแยกด้วยความสว่างไม่ได้ ใช้พื้นที่ที่เส้นขอบล้อมไว้แทน
    enclosed = cv2.bitwise_not(cv2.dilate(cv2.Canny(light, 12, 36), _box(3)))
    flat = flat.astype(np.float32)

    best, best_area = None, MIN_AREA * height * width
    for mask in (bright, enclosed):
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, _box(5))
        for contour in cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)[0]:
            hull = cv2.convexHull(contour)
            area = cv2.contourArea(hull)
            if area <= best_area or cv2.contourArea(contour) < 0.86 * area:
                continue
            sides = cv2.minAreaRect(hull)[1]
            corners = cv2.approxPolyDP(hull, 0.03 * cv2.arcLength(hull, True), True)
            if len(corners) != 4 or area < 0.86 * sides[0] * sides[1] or max(sides) > 2.4 * min(sides):
                continue
            x, y, w, h = cv2.boundingRect(hull)
            # ชิดขอบรูปสามด้านขึ้นไปคือพื้นหลัง หรือเอกสารที่เต็มภาพแล้ว
            if (x <= 2) + (y <= 2) + (x + w >= width - 2) + (y + h >= height - 2) >= 3:
                continue
            box = (x / scale, y / scale, w / scale, h / scale)
            if area > SCREEN_STRAIGHT * w * h and _is_screen(image, box):
                continue
            if _is_paper(flat, hull):
                best, best_area = box, area
    return best


def trim(image: np.ndarray) -> tuple[np.ndarray, bool]:
    """ภาพที่ตัดเหลือแผ่นกระดาษ กับถ่ายไกลไปไหม หากระดาษไม่เจอคืนภาพเดิม"""
    found = find_paper(image)
    if found is None:
        return image, False
    x, y, w, h = found
    margin = MARGIN * max(w, h)
    paper = image[max(0, round(y - margin)):round(y + h + margin),
                  max(0, round(x - margin)):round(x + w + margin)]
    return paper, max(w / image.shape[1], h / image.shape[0]) < FAR_FILL
