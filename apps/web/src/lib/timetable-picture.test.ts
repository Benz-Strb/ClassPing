import { expect, test } from "vitest";
import { buildTimetableGrid } from "../../../mobile/src/lib/timetable-grid";
import { drawTable, fullPicture, pictureScale, tableOnly } from "./timetable-picture";

const row = { courseCode: "CE360", courseName: "บล็อกเชน", section: "511", roomName: "51106", teacherName: "ผู้สอน", weekday: 1, startTime: "09:00", endTime: "10:30" };

test("ตารางรวมเรียงวันตามที่ขอ และไม่บอกชื่อผู้สอนซ้ำทุกคาบ", () => {
  const { xml, placements } = drawTable([{ ...row, weekday: 0 }, row], (text) => text, { days: [1, 2, 3, 4, 5, 6, 0], compact: true });
  expect(placements.map((item) => item.weekday)).toEqual([1, 0]);
  expect(xml).toContain("09:00 – 10:30 ห้อง 51106");
  expect(xml).not.toContain("ผู้สอน");
});

test("รูปที่บันทึกมีหัวของตัวเองและตารางครบ ไม่เอาหัวข้อเดิมมาซ้ำ", () => {
  const grid = buildTimetableGrid([row]);
  const table = tableOnly(grid);
  expect(table.xml).toContain(`viewBox="0 56 ${grid.width} ${table.height}"`);
  const picture = fullPicture(grid, "CE360 <บล็อก>", "กลุ่ม 511");
  expect(picture.xml).toContain("CE360 &lt;บล็อก&gt;");
  expect(picture.width).toBeGreaterThan(grid.width);
  expect(picture.xml.match(/<svg/g)).toHaveLength(2);
});

test("คมสองเท่า แต่ตารางใหญ่มากไม่เกินที่มือถือวาดได้", () => {
  expect(pictureScale(1996, 1000)).toBe(2);
  const scale = pictureScale(4400, 3000);
  expect(4400 * 3000 * scale ** 2).toBeLessThanOrEqual(16_000_001);
});
