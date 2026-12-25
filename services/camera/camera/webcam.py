import logging
import sys
import threading
import time

import cv2

log = logging.getLogger("camera")

JPEG_QUALITY = 92
# อ่านภาพไม่ได้ติดกันเท่านี้ (ราว 3 วิ) ถือว่ากล้องมีปัญหา
FAILS_BEFORE_WARNING = 30


class Webcam:
    """อ่านภาพจากกล้องตลอดใน thread แยก read() ได้ภาพล่าสุดเสมอ ไม่ใช่ภาพเก่าที่ค้างใน buffer

    ภาพอยู่ในหน่วยความจำเท่านั้น ไม่บันทึกลงดิสก์
    """

    def __init__(
        self,
        index: int | str,
        max_width: int,
        size: tuple[int, int] = (1920, 1080),
        fps: int | None = None,
    ):
        # index เป็นหมายเลข หรือ path ของกล้อง เช่น /dev/v4l/by-path/... (Linux ชื่อไม่สลับตอนรีบูต)
        self.index = index
        self.size = size
        self.fps = fps
        self.max_width = max_width
        self._cap: cv2.VideoCapture | None = None
        self._frame = None
        self._fresh = False
        self._lock = threading.Lock()
        self._running = False
        self._thread: threading.Thread | None = None

    def open(self) -> None:
        if sys.platform == "darwin":
            backend = cv2.CAP_AVFOUNDATION
        elif sys.platform.startswith("linux"):
            backend = cv2.CAP_V4L2
        else:
            backend = cv2.CAP_ANY
        cap = cv2.VideoCapture(self.index, backend)
        if not cap.isOpened():
            raise RuntimeError(f"เปิดกล้อง {self.index} ไม่ได้")
        if backend == cv2.CAP_V4L2:
            # ค่าเริ่มต้นของ OpenCV บน Linux เป็น YUYV ที่ 1080p ได้แค่ 5 ภาพ/วิ และกิน USB เยอะ
            cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.size[0])
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.size[1])
        if self.fps:
            cap.set(cv2.CAP_PROP_FPS, self.fps)
        self._cap = cap
        self._running = True
        self._thread = threading.Thread(target=self._grab, daemon=True)
        self._thread.start()

    def _grab(self) -> None:
        fails = 0
        while self._running and self._cap is not None:
            ok, frame = self._cap.read()
            if ok:
                fails = 0
                with self._lock:
                    self._frame = frame
                    self._fresh = True
                continue
            fails += 1
            if fails == FAILS_BEFORE_WARNING:
                log.warning("อ่านภาพจากกล้อง %s ไม่ได้ ตรวจสายกล้อง", self.index)
            # กล้องหลุดแล้ว read() คืนทันที ถ้าไม่พักจะกิน CPU เต็ม
            time.sleep(0.1)

    def latest_raw(self):
        """ภาพล่าสุดแบบยังไม่ย่อ ไม่ล้างภาพ (ให้วิดีโอใช้ร่วมกับการส่งภาพเช็คชื่อ)"""
        with self._lock:
            return self._frame

    def read(self) -> bytes | None:
        with self._lock:
            frame = self._frame if self._fresh else None
            self._fresh = False
        if frame is None:
            return None
        height, width = frame.shape[:2]
        if width > self.max_width:
            size = (self.max_width, round(height * self.max_width / width))
            frame = cv2.resize(frame, size, interpolation=cv2.INTER_AREA)
        ok, buffer = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY])
        return buffer.tobytes() if ok else None

    def close(self) -> None:
        self._running = False
        if self._thread is not None:
            self._thread.join(timeout=2)
        if self._cap is not None:
            self._cap.release()
        self._cap = None
        self._frame = None
        self._fresh = False
