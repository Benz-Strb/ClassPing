import { expect, it } from "vitest";
import { courseLabel, roomLabel } from "./text";

it.each([
  ["593", "ห้อง 593"],
  ["ห้องประชุม 1", "ห้องประชุม 1"],
  ["อาคาร 6", "อาคาร 6"],
  ["Online", "Online"],
  ["", "ยังไม่ระบุห้อง"],
  [null, "ยังไม่ระบุห้อง"],
])("ชื่อห้อง %s แสดงเป็น %s", (name, label) => expect(roomLabel(name)).toBe(label));

it("วิชาที่ไม่มีกลุ่มแสดงแค่รหัส", () => {
  expect(courseLabel({ code: "CE498", section: "315" })).toBe("CE498 กลุ่ม 315");
  expect(courseLabel({ code: "CE498", section: null })).toBe("CE498");
});
