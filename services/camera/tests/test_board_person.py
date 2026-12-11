import os
import time
from pathlib import Path

import cv2
import pytest

pytest.importorskip("rknnlite.api")

from camera.person import YoloxDetector

pytestmark = pytest.mark.board

ONNX = Path(
    os.environ.get("DOOR_ONNX", Path.home() / "workspace/classping-webcam/models/yolox_s.onnx")
)
RKNN = Path(os.environ.get("DOOR_RKNN", Path.home() / "workspace/classping-models/yolox_s.rknn"))
SAMPLE = os.environ.get("PERSON_SAMPLE") or os.environ.get("INSIGHTFACE_SAMPLE")
RUNS = 50


def iou(a, b) -> float:
    w = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    h = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = w * h
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union


def test_rknn_matches_onnx():
    if not SAMPLE or not Path(SAMPLE).exists():
        pytest.skip("ตั้ง PERSON_SAMPLE เป็นภาพทดสอบก่อน")
    for path in (ONNX, RKNN):
        if not path.exists():
            pytest.skip(f"ไม่มี {path}")
    frame = cv2.imread(SAMPLE)
    # กล้องประตูให้ภาพ 16:9 (1280x720) ตัดกลางภาพให้เป็นสัดส่วนเดียวกัน ไม่งั้น NPU (640x384) ย่อเล็กกว่า CPU
    height = min(frame.shape[0], frame.shape[1] * 9 // 16)
    top = (frame.shape[0] - height) // 2
    frame = frame[top : top + height]
    ref = YoloxDetector(str(ONNX)).detect(frame)
    npu = YoloxDetector(str(RKNN))
    try:
        got = npu.detect(frame)
        start = time.perf_counter()
        for _ in range(RUNS):
            npu.detect(frame)
        ms = (time.perf_counter() - start) / RUNS * 1000
    finally:
        npu.close()
    pairs = [max(ref, key=lambda r, g=g: iou(g, r)) for g in got]
    ious = [iou(g, r) for g, r in zip(got, pairs)]
    diffs = [abs(g.score - r.score) for g, r in zip(got, pairs)]
    print(
        f"\nคน {len(got)} (CPU {len(ref)}) IoU ต่ำสุด {min(ious, default=0):.4f}"
        f" คะแนนต่างสูงสุด {max(diffs, default=0):.4f} {ms:.1f} ms/ภาพ ({1000 / ms:.1f} ภาพ/วินาที)"
    )
    assert len(ref) > 0
    assert len(got) == len(ref)
    assert min(ious) >= 0.98
    assert max(diffs) <= 0.02
