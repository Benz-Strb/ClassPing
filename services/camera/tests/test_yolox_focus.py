import sys
from pathlib import Path

import numpy as np
import pytest

onnx = pytest.importorskip("onnx")
ort = pytest.importorskip("onnxruntime")
from onnx import TensorProto, helper, numpy_helper

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from yolox_focus import focus_to_conv


def focus_model():
    """Focus แบบที่ YOLOX export: Slice แกน 2 แล้วแกน 3 ทีละ 2 ต่อด้วย Concat ลำดับ TL BL TR BR"""
    nodes, inits = [], []

    def const(name, value):
        inits.append(numpy_helper.from_array(np.array(value, np.int64), name))

    const("big", [2**62])
    const("ax2", [2])
    const("ax3", [3])
    const("step", [2])
    const("s0", [0])
    const("s1", [1])
    outs = []
    for i, (dy, dx) in enumerate([(0, 0), (1, 0), (0, 1), (1, 1)]):
        nodes.append(
            helper.make_node("Slice", ["images", f"s{dy}", "big", "ax2", "step"], [f"h{i}"])
        )
        nodes.append(
            helper.make_node("Slice", [f"h{i}", f"s{dx}", "big", "ax3", "step"], [f"o{i}"])
        )
        outs.append(f"o{i}")
    nodes.append(helper.make_node("Concat", outs, ["cat"], axis=1))
    nodes.append(helper.make_node("Relu", ["cat"], ["out"]))
    graph = helper.make_graph(
        nodes,
        "focus",
        [helper.make_tensor_value_info("images", TensorProto.FLOAT, [1, 3, 8, 6])],
        [helper.make_tensor_value_info("out", TensorProto.FLOAT, [1, 12, 4, 3])],
        inits,
    )
    # onnxruntime รองรับ IR ไม่เกิน 13 แต่ onnx รุ่นใหม่สร้าง IR 14 โดยปริยาย
    return helper.make_model(graph, opset_imports=[helper.make_opsetid("", 11)], ir_version=10)


def run(model, x):
    sess = ort.InferenceSession(model.SerializeToString(), providers=["CPUExecutionProvider"])
    return sess.run(None, {"images": x})[0]


def test_focus_becomes_equal_conv():
    model = focus_model()
    x = np.random.default_rng(0).uniform(0, 255, (1, 3, 8, 6)).astype(np.float32)
    expected = run(model, x)
    assert focus_to_conv(model)
    onnx.checker.check_model(model)
    assert [n.op_type for n in model.graph.node] == ["Conv", "Relu"]
    np.testing.assert_allclose(run(model, x), expected, atol=1e-4)


def test_model_without_focus_is_left_alone():
    model = focus_model()
    del model.graph.node[:8]
    assert not focus_to_conv(model)


def test_slice_without_axes_or_steps_is_not_focus():
    model = focus_model()
    for node in model.graph.node:
        if node.op_type == "Slice":
            del node.input[3:]
    assert not focus_to_conv(model)


def test_computed_slice_starts_are_not_focus():
    model = focus_model()
    model.graph.node[0].input[1] = "images"  # starts ไม่ใช่ค่าคงที่
    assert not focus_to_conv(model)
