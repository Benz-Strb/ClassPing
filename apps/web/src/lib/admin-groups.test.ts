import { describe, expect, it } from "vitest";
import { academicYearOf, roomGroups, roomParts, studentYear, userGroups } from "./admin-groups";

describe("DPU room codes", () => {
  it.each([
    ["141", 1, 4, "1"], ["213A", 2, 1, "3A"], ["351", 3, 5, "1"],
    ["3102", 3, 10, "2"], ["5302", 5, 3, "02"], ["51103", 5, 11, "03"],
    ["6101", 6, 1, "01"], ["7425", 7, 4, "25"], ["1011", 10, 1, "1"],
    ["11201", 11, 2, "01"], ["ห้อง 20609", 20, 6, "09"], ["1A", null, null, "1A"],
  ])("splits %s", (name, building, floor, sequence) => {
    expect(roomParts(name)).toEqual({ building, floor, sequence });
  });
  it("sorts buildings, floors and sequences numerically", () => {
    const groups = roomGroups(["1A", "1011", "3102", "351", "3101"].map(name => ({ name, id: name })));
    expect(groups.map(group => group.building)).toEqual([3, 10, null]);
    expect(groups[0].floors.map(item => item.floor)).toEqual([5, 10]);
    expect(groups[0].floors[1].rooms.map(item => item.name)).toEqual(["3101", "3102"]);
  });
});

describe("student year", () => {
  it.each([["2026-07-31", 2568], ["2026-08-01", 2569], ["2026-12-31", 2569], ["2027-01-01", 2569]])(
    "%s is academic year %i", (date, year) => {
      expect(academicYearOf(date)).toBe(year);
    });
  it("counts the admission year as year one", () => {
    expect(studentYear("66112126", 2569)).toBe(4);
    expect(studentYear("69112126", 2569)).toBe(1);
    expect(studentYear("65112126", 2569)).toBe(5);
  });
  it.each([null, "", "abc", "70112126"])("keeps unclassified ids visible: %s", id => {
    expect(studentYear(id, 2569)).toBeNull();
  });
});

it("แยกผู้ใช้ตามชั้นปี อาจารย์ และผู้ดูแล", () => {
  const user = (role: string, studentId: string | null = null) => ({ role, studentId }) as Parameters<typeof userGroups>[0][number];
  const groups = userGroups([user("student", "69000001"), user("student", "66000001"), user("student"), user("teacher"), user("admin"), user("admin")], 2569);
  expect(groups.map((group) => [group.title, group.members.length])).toEqual([
    ["นักศึกษา · ชั้นปีที่ 1", 1], ["นักศึกษา · ชั้นปีที่ 4", 1], ["นักศึกษา · ไม่ระบุชั้นปี", 1], ["อาจารย์", 1], ["ผู้ดูแลระบบ", 2],
  ]);
});
