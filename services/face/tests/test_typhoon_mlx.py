import numpy as np


def test_clean_text_drops_figures_signatures_markdown_and_loops():
    from app.typhoon_mlx import clean_text

    raw = (
        '## ใบรับรองแพทย์\n'
        'โทร. 0-2596-7888\n'
        'Tel. 0-2596-7888\n'
        'โทร. 0-2596-7888\n'
        'Tel. 0-2596-7888\n'
        '**วันที่** 29 ตุลาคม 2569\n'
        '<figure>\n'
        'ภาพตราประทับสีน้ำเงิน\n'
        '</figure>\n'
        '(ลายเซ็น)\n'
        'แพทย์ผู้ตรวจ\n'
        'แพทย์ผู้ตรวจ'
    )
    # ซ้ำแบบมีบรรทัดอื่นคั่น เช่นเบอร์โทรสำนักงานใหญ่กับสาขา เป็นข้อความจริงของเอกสาร เก็บไว้
    assert clean_text(raw) == (
        'ใบรับรองแพทย์\n'
        'โทร. 0-2596-7888\n'
        'Tel. 0-2596-7888\n'
        'โทร. 0-2596-7888\n'
        'Tel. 0-2596-7888\n'
        'วันที่ 29 ตุลาคม 2569\n'
        '\n'
        'แพทย์ผู้ตรวจ'
    )


def test_resize_enlarges_small_images_and_keeps_detail_of_camera_photos():
    from app.typhoon_mlx import LONG_SIDE, MAX_ENLARGE, PHOTO_LONG_SIDE, resize

    assert max(resize(np.zeros((700, 500, 3), np.uint8)).shape) == LONG_SIDE
    assert resize(np.zeros((100, 80, 3), np.uint8)).shape[:2] == (100 * MAX_ENLARGE, 80 * MAX_ENLARGE)
    assert max(resize(np.zeros((2000, 1500, 3), np.uint8)).shape) == LONG_SIDE
    assert max(resize(np.zeros((4032, 3024, 3), np.uint8)).shape) == PHOTO_LONG_SIDE
    # ตัดโต๊ะออกแล้วยังเป็นรูปจากกล้อง ย่อเหลือ 1280 ชื่อเริ่มอ่านผิด
    assert max(resize(np.zeros((2200, 1500, 3), np.uint8), 4032).shape) == PHOTO_LONG_SIDE
    assert max(resize(np.zeros((900, 640, 3), np.uint8), 2000).shape) == LONG_SIDE


def test_is_looping_only_when_the_same_line_repeats_to_the_end():
    from app.typhoon_mlx import MAX_SAME_LINES, is_looping

    assert is_looping('หัวเรื่อง\n' + 'สารบรรณ\n' * MAX_SAME_LINES + 'สาร')
    assert not is_looping('สารบรรณ\n' * (MAX_SAME_LINES - 1) + 'สาร')
    assert not is_looping('โทร.\nTel.\n' * MAX_SAME_LINES)
    assert not is_looping('\n' * 50)
