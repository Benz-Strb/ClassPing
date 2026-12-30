import { expect, it, vi } from "vitest";
import { fromCourseRulesForm, fromRulesForm, toCourseRulesForm, toRulesForm } from "./rule-fields";

vi.mock("@/lib/i18n", () => ({ useT: () => (text: string) => text }));
vi.mock("./controls", () => ({ NumberInput: "input" }));
const rules = { lateAfterMin: 15, absentAfterMin: 30, outOfRoomLimitMin: 10 };

it("เปิดดูแล้วบันทึกโดยไม่แก้ ได้ค่าเดิม ทั้งที่จำกัด ไม่จำกัด และ 0 ครั้ง", () => {
  for (const maxMissed of [null, 0, 3, 100]) {
    const saved = { ...rules, maxMissed };
    expect(fromCourseRulesForm(toCourseRulesForm(saved))).toEqual(saved);
  }
});

it("เลิกจำกัดแล้วเลขที่พิมพ์ค้างไม่ถูกส่งไป", () => {
  expect(fromCourseRulesForm({ ...toCourseRulesForm({ ...rules, maxMissed: 5 }), limitMissed: false }).maxMissed).toBeNull();
});

it("เกณฑ์ของวิชาเอาไปตั้งต้นคาบสอบ จำนวนครั้งที่ขาดและลาไม่ติดไปด้วย", () => {
  expect(fromRulesForm(toRulesForm({ ...rules, maxMissed: 5 } as never))).toEqual(rules);
});
