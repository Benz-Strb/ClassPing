import sys
import types

import numpy as np
import pytest

from camera import person
from camera.person import SIZE, YoloxDetector


class FakeModel:
    name = "fake"
    size = (SIZE, SIZE)

    def __init__(self, out):
        self.out = out
        self.canvas = None

    def run(self, canvas):
        self.canvas = canvas
        return self.out

    def close(self):
        pass


def raw_with_person(cx, cy, w, h, score=0.9, size=(SIZE, SIZE)):
    """ผลดิบ (จำนวนจุด, 85) ที่มีคนหนึ่งคนที่ cell stride 8 ใกล้จุดกลาง (พิกัดภาพที่ป้อนโมเดล)"""
    cells, stride = person.grid(size)
    out = np.zeros((len(cells), 85), np.float32)
    gx, gy = int(cx // 8), int(cy // 8)
    row = gy * (size[0] // 8) + gx
    assert stride[row, 0] == 8
    out[row, 0:2] = [cx / 8 - gx, cy / 8 - gy]
    out[row, 2:4] = np.log([w / 8, h / 8])
    out[row, 4] = 1.0
    out[row, 5] = score
    return out


def test_grid_matches_input_size():
    cells, stride = person.grid((640, 384))
    assert len(cells) == 80 * 48 + 40 * 24 + 20 * 12
    assert cells[80].tolist() == [0, 1]  # แถวที่ 2 ของ stride 8
    assert stride[-1, 0] == 32


def test_onnx_keeps_square_input():
    canvas, ratio = person.letterbox(np.zeros((720, 1280, 3), np.uint8))
    assert canvas.shape == (SIZE, SIZE, 3)
    assert ratio == 0.5


def test_decode_maps_back_to_frame():
    # ภาพ 1280x720 ย่อครึ่ง (ratio 0.5) คนกลาง (200,150) ขนาด 80x160 ในภาพ 640
    model = FakeModel(raw_with_person(200, 150, 80, 160))
    boxes = YoloxDetector("ignored.onnx", model=model).detect(np.zeros((720, 1280, 3), np.uint8))
    assert model.canvas.shape == (SIZE, SIZE, 3)
    assert model.canvas.dtype == np.uint8
    assert model.canvas[400, 0, 0] == 114  # ส่วนที่เติม
    assert len(boxes) == 1
    assert boxes[0][:4] == pytest.approx((320, 140, 480, 460), abs=1e-3)
    assert boxes[0].score == pytest.approx(0.9)


def test_decode_drops_low_scores():
    model = FakeModel(raw_with_person(200, 150, 80, 160, score=0.3))
    assert YoloxDetector("x.onnx", model=model).detect(np.zeros((640, 640, 3), np.uint8)) == []


class FakeLite:
    NPU_CORE_0, NPU_CORE_1, NPU_CORE_2 = 1, 2, 4

    def __init__(self, verbose=False):
        self.core = None
        self.released = False
        self.fail_init = False

    def load_rknn(self, path):
        self.path = path
        return 0

    def init_runtime(self, core_mask=None):
        self.core = core_mask
        return -1 if FakeLite.fail_init else 0

    def inference(self, inputs, data_format):
        assert data_format == "nhwc"
        width, height = person.RKNN_SIZE
        assert inputs[0].shape == (1, height, width, 3)
        assert inputs[0].dtype == np.uint8
        return [raw_with_person(200, 150, 80, 160, size=person.RKNN_SIZE)[None]]

    def release(self):
        self.released = True


@pytest.fixture
def fake_rknn(monkeypatch):
    FakeLite.fail_init = False
    module = types.ModuleType("rknnlite.api")
    module.RKNNLite = FakeLite
    monkeypatch.setitem(sys.modules, "rknnlite", types.ModuleType("rknnlite"))
    monkeypatch.setitem(sys.modules, "rknnlite.api", module)


def test_rknn_file_uses_npu_core_2(fake_rknn):
    model = person.load_model("/models/yolox_s.RKNN")
    assert isinstance(model, person.RknnModel)
    assert model.lite.path == "/models/yolox_s.RKNN"
    assert model.lite.core == FakeLite.NPU_CORE_2
    # ภาพประตู 1280x720 ย่อครึ่งเหลือ 640x360 ใส่กรอบ 640x384
    boxes = YoloxDetector("", model=model).detect(np.zeros((720, 1280, 3), np.uint8))
    assert boxes[0][:4] == pytest.approx((320, 140, 480, 460), abs=1e-3)
    model.close()
    assert model.lite.released


def test_rknn_init_failure_releases(fake_rknn, monkeypatch):
    FakeLite.fail_init = True
    made = []
    monkeypatch.setattr(FakeLite, "release", lambda self: made.append(self))
    with pytest.raises(RuntimeError):
        person.load_model("yolox_s.rknn")
    assert len(made) == 1


def test_onnx_file_keeps_onnxruntime(monkeypatch):
    seen = []
    monkeypatch.setattr(person, "OnnxModel", lambda path: seen.append(path) or "onnx")
    assert person.load_model("models/yolox_s.onnx") == "onnx"
    assert seen == ["models/yolox_s.onnx"]


def test_rknn_without_lite_gives_clear_error(monkeypatch):
    monkeypatch.setitem(sys.modules, "rknnlite.api", None)  # import แล้ว ImportError
    with pytest.raises(RuntimeError, match="rknn-toolkit-lite2"):
        person.load_model("yolox_s.rknn")


def test_door_main_exits_1_without_lite(monkeypatch, tmp_path, caplog):
    from camera import door_main

    model = tmp_path / "yolox_s.rknn"
    model.write_bytes(b"x")
    monkeypatch.setitem(sys.modules, "rknnlite.api", None)
    monkeypatch.setenv("DOOR_CAMERA_TOKEN", "t")
    monkeypatch.setenv("DOOR_MODEL_PATH", str(model))
    monkeypatch.setenv("DOOR_QUAD", "0.1,0.1,0.9,0.1,0.9,0.9,0.1,0.9")
    monkeypatch.setenv("DOOR_CAMERA_DEVICE", "/dev/null-camera")
    opened = []
    monkeypatch.setattr(door_main, "Webcam", lambda **kw: opened.append(kw))
    assert door_main.main() == 1
    assert not opened
    assert "rknn-toolkit-lite2" in caplog.text


def test_warns_once_when_npu_frame_is_not_16_9(caplog):
    model = FakeModel(np.zeros((len(person.grid(person.RKNN_SIZE)[0]), 85), np.float32))
    model.size = person.RKNN_SIZE
    detector = YoloxDetector("", model=model)
    detector.detect(np.zeros((720, 1280, 3), np.uint8))
    assert "16:9" not in caplog.text
    detector._warned = False
    detector.detect(np.zeros((480, 640, 3), np.uint8))
    detector.detect(np.zeros((480, 640, 3), np.uint8))
    assert caplog.text.count("16:9") == 1
