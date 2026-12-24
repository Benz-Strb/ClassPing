"""ตัวหาคน (YOLOX-s) กับตัวตามคน (ByteTrack) ใช้ค่าตามที่วัดไว้ตอนทดลองหน้าประตู"""

import logging
import time
from collections.abc import Callable

import cv2
import numpy as np
import onnxruntime as ort
import supervision as sv
from trackers import ByteTrackTracker

from camera.door import Box

log = logging.getLogger("camera")

SIZE = 640
CONFIDENCE = 0.4
NMS_IOU = 0.45
# ช่วงเฟรมอ้างอิงของ ByteTrack เวลาจริงระหว่างภาพส่งเข้าไปเองทุกครั้ง บอร์ดช้าลงก็ยังตามคนถูก
TRACK_FPS = 15
# วัดแล้ว 3 thread เร็วเท่าค่าเดิม แต่ใช้ CPU ราวครึ่งเดียว
THREADS = 3
# Mac ชิป Apple: ให้ GPU รันแทน วัดแล้ว 25 ms/ภาพ ใช้ CPU ราว 11% ที่ 15 ภาพ/วินาที
# (CPU 3 thread 135 ms/ภาพ เกือบ 300%) คะแนนต่างจาก CPU ไม่เกิน 0.0002
COREML = ("CoreMLExecutionProvider", {"MLComputeUnits": "CPUAndGPU"})


def providers() -> list:
    if COREML[0] in ort.get_available_providers():
        return [COREML, "CPUExecutionProvider"]
    return ["CPUExecutionProvider"]


# บอร์ด RK3588: ไฟล์ .rknn รันบน NPU core 2 เพราะ core 0 (หาหน้า 2560x1440) กับ core 1 (embedding)
# ของ classping-camera หนักกว่า core 2 ที่มีแค่ liveness ภาพ 80x80
NPU_CORE = "NPU_CORE_2"
# ขนาดภาพเข้า (กว้าง, สูง) ของ yolox_s.rknn ต้องตรงกับ scripts/convert_models.py
# ภาพประตู 1280x720 ย่อเหลือ 640x360 เท่ากับบน CPU แต่เติมขอบล่างแค่ถึง 384 ไม่ใช่ 640
# วัดบนบอร์ดแล้ว 640x640 ใช้ราว 120 ms/ภาพ 640x384 ราว 65 ms (ได้ราว 15 ภาพ/วินาที)
RKNN_SIZE = (640, 384)


def letterbox(frame, size: tuple[int, int] = (SIZE, SIZE)) -> tuple[np.ndarray, float]:
    """ย่อให้พอดีกรอบ (กว้าง, สูง) วางมุมซ้ายบน เติม 114 คืนภาพ uint8 BGR กับอัตราส่วนที่ย่อ"""
    height, width = frame.shape[:2]
    ratio = min(size[1] / height, size[0] / width)
    canvas = np.full((size[1], size[0], 3), 114, np.uint8)
    resized = cv2.resize(frame, (int(width * ratio), int(height * ratio)))
    canvas[: resized.shape[0], : resized.shape[1]] = resized
    return canvas, ratio


def grid(size: tuple[int, int] = (SIZE, SIZE)) -> tuple[np.ndarray, np.ndarray]:
    grids, strides = [], []
    for stride in (8, 16, 32):
        nx, ny = size[0] // stride, size[1] // stride
        gx, gy = np.meshgrid(np.arange(nx), np.arange(ny))
        grids.append(np.stack([gx, gy], 2).reshape(-1, 2))
        strides.append(np.full((nx * ny, 1), stride))
    return np.concatenate(grids).astype(np.float32), np.concatenate(strides).astype(np.float32)


def decode(out: np.ndarray, ratio: float, cells: np.ndarray, stride: np.ndarray) -> list[Box]:
    """ถอดผลดิบ (จำนวนจุด, 85) เป็นกรอบคนในพิกัดภาพเดิม แล้วทำ NMS"""
    center = (out[:, :2] + cells) * stride
    size = np.exp(out[:, 2:4]) * stride
    score = out[:, 4] * out[:, 5]  # objectness x คลาส 0 (คน)
    keep = score > CONFIDENCE
    center, size, score = center[keep], size[keep], score[keep]
    xyxy = np.concatenate([center - size / 2, center + size / 2], 1) / ratio
    if not len(xyxy):
        return []
    indexes = cv2.dnn.NMSBoxes(
        [[float(a), float(b), float(c - a), float(d - b)] for a, b, c, d in xyxy],
        score.tolist(),
        CONFIDENCE,
        NMS_IOU,
    )
    indexes = np.asarray(indexes, dtype=int).reshape(-1)
    return [Box(*map(float, xyxy[i]), float(score[i])) for i in indexes]


class OnnxModel:
    size = (SIZE, SIZE)

    def __init__(self, model_path: str):
        chosen = providers()
        options = ort.SessionOptions()
        # GPU ทำงานหลัก thread ที่เหลือแค่วนรอ วัดแล้ว 1 thread ใช้ CPU 11 ms/ภาพ 3 thread 41 ms
        options.intra_op_num_threads = 1 if chosen[0] == COREML else THREADS
        self.session = ort.InferenceSession(model_path, options, providers=chosen)
        self.name = self.session.get_providers()[0]

    def run(self, canvas: np.ndarray) -> np.ndarray:
        blob = canvas.astype(np.float32).transpose(2, 0, 1)[None]
        return self.session.run(None, {"images": blob})[0][0]

    def close(self) -> None:
        pass


class RknnModel:
    """ไฟล์ .rknn จาก scripts/convert_models.py (FP16 mean 0 std 1) ป้อนภาพ uint8 BGR ได้เลย"""

    size = RKNN_SIZE

    def __init__(self, model_path: str):
        try:
            from rknnlite.api import RKNNLite
        except ImportError as error:
            raise RuntimeError("ต้องติดตั้ง rknn-toolkit-lite2 เพื่อใช้ไฟล์ .rknn") from error

        self.lite = RKNNLite(verbose=False)
        try:
            if self.lite.load_rknn(model_path) != 0:
                raise RuntimeError(f"โหลด {model_path} ไม่สำเร็จ")
            if self.lite.init_runtime(core_mask=getattr(RKNNLite, NPU_CORE)) != 0:
                raise RuntimeError(f"เริ่ม NPU สำหรับ {model_path} ไม่สำเร็จ")
        except BaseException:
            self.lite.release()
            raise
        self.name = f"NPU ({NPU_CORE})"

    def run(self, canvas: np.ndarray) -> np.ndarray:
        out = self.lite.inference(inputs=[canvas[None]], data_format="nhwc")[0]
        return np.asarray(out, np.float32).reshape(-1, 85)

    def close(self) -> None:
        self.lite.release()


def load_model(model_path: str):
    """ไฟล์ .rknn ใช้ NPU ของบอร์ด นอกนั้นใช้ onnxruntime เหมือนเดิม"""
    if model_path.lower().endswith(".rknn"):
        return RknnModel(model_path)
    return OnnxModel(model_path)


class YoloxDetector:
    """YOLOX-s: ย่อแบบ letterbox (เติม 114) ภาพ BGR 0-255 ผลดิบต้องถอด grid เอง แล้วทำ NMS"""

    def __init__(self, model_path: str, model=None):
        self.model = model if model is not None else load_model(model_path)
        log.info("หาคนด้วย %s", self.model.name)
        self.grid, self.stride = grid(self.model.size)
        self._warned = False

    def detect(self, frame) -> list[Box]:
        if not self._warned and self.model.size != (SIZE, SIZE):
            height, width = frame.shape[:2]
            if abs(width / height - 16 / 9) > 0.05:
                log.warning(
                    "ภาพ %dx%d ไม่ใช่ 16:9 โมเดล NPU %dx%d จะย่อภาพเล็กกว่าบน CPU",
                    width,
                    height,
                    *self.model.size,
                )
            self._warned = True
        canvas, ratio = letterbox(frame, self.model.size)
        return decode(self.model.run(canvas), ratio, self.grid, self.stride)

    def close(self) -> None:
        self.model.close()


class ByteTrack:
    """ห่อ ByteTrack ให้รับ/คืนเป็น Box"""

    def __init__(self, now: Callable[[], float] = time.monotonic):
        self._tracker = ByteTrackTracker(frame_rate=TRACK_FPS)
        self._now = now

    def update(self, boxes: list[Box]) -> list[tuple[int, Box]]:
        detections = sv.Detections(
            xyxy=np.array([b[:4] for b in boxes], dtype=np.float32).reshape(-1, 4),
            confidence=np.array([b.score for b in boxes], dtype=np.float32),
            class_id=np.zeros(len(boxes), dtype=int),
        )
        tracked = self._tracker.update(detections, timestamp=self._now())
        if not len(tracked):
            return []
        return [
            (int(tid), Box(*map(float, xyxy), float(score)))
            for xyxy, tid, score in zip(tracked.xyxy, tracked.tracker_id, tracked.confidence)
            if tid >= 0
        ]

    def reset(self) -> None:
        self._tracker.reset()
