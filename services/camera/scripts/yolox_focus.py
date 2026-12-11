"""Focus ของ YOLOX (Slice ทีละ 2 พิกเซล 4 ชุดแล้ว Concat) RKNN รันบน CPU ช้า เปลี่ยนเป็น Conv ที่ได้ผลเท่ากัน"""

import numpy as np
from onnx import NodeProto, helper, numpy_helper


def focus_to_conv(model):
    """แทน Focus ตัวแรกด้วย Conv 2x2 stride 2 ที่ weight เป็น 0/1 คืน True ถ้าเจอและแทนแล้ว"""
    graph = model.graph
    values = {i.name: numpy_helper.to_array(i) for i in graph.initializer}
    for node in graph.node:
        if node.op_type == "Constant" and node.attribute and node.attribute[0].name == "value":
            values[node.output[0]] = numpy_helper.to_array(node.attribute[0].t)
    by_output = {o: n for n in graph.node for o in n.output}
    if not graph.input:
        return False
    source = graph.input[0].name
    dims = graph.input[0].type.tensor_type.shape.dim
    channels = dims[1].dim_value if len(dims) > 1 else 0
    if channels <= 0:
        return False

    def offsets(name):
        """ตาม Slice ย้อนไปถึง input คืน (แถวเริ่ม, คอลัมน์เริ่ม, รายการ node)"""
        start, chain = {}, []
        while name != source:
            node = by_output.get(name)
            if node is None or node.op_type != "Slice":
                return None
            # ต้องเป็นแบบ opset 10 ขึ้นไปที่ starts/axes/steps เป็นค่าคงที่ครบ ไม่งั้นไม่ใช่ Focus ที่รู้จัก
            if len(node.input) < 5 or any(node.input[i] not in values for i in (1, 3, 4)):
                return None
            starts, axes, steps = (values[node.input[i]].tolist() for i in (1, 3, 4))
            if steps != [2] * len(axes):
                return None
            start.update(zip(axes, starts))
            chain.append(node)
            name = node.input[0]
        if sorted(start) != [2, 3]:
            return None
        return start[2], start[3], chain

    for concat in graph.node:
        if concat.op_type != "Concat" or len(concat.input) != 4:
            continue
        found = [offsets(i) for i in concat.input]
        if None in found:
            continue
        weight = np.zeros((4 * channels, channels, 2, 2), np.float32)
        for b, (dy, dx, _) in enumerate(found):
            for c in range(channels):
                weight[b * channels + c, c, dy, dx] = 1
        name = concat.name + "_focus"
        graph.initializer.append(numpy_helper.from_array(weight, name + "_w"))
        conv = helper.make_node(
            "Conv",
            [source, name + "_w"],
            list(concat.output),
            name=name,
            kernel_shape=[2, 2],
            strides=[2, 2],
        )
        # เทียบด้วยชื่อ output เพราะ protobuf อาจสร้าง object ใหม่ทุกครั้งที่อ่าน
        drop = {n.output[0] for _, _, chain in found for n in chain}
        kept = []
        for node in graph.node:
            if node.output[0] == concat.output[0]:
                kept.append(conv)
            elif node.output[0] not in drop:
                copy = NodeProto()
                copy.CopyFrom(node)
                kept.append(copy)
        del graph.node[:]
        graph.node.extend(kept)
        return True
    return False
