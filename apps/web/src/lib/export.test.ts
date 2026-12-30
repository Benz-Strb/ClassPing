import { describe, expect, it } from "vitest";
import { buildExportQuery, datePresets, DEFAULT_FILE, describeFilters, exportProblem, NO_FILTERS, partsOf, type ExportPreview } from "./export";

const query = (filters = {}, file = {}) => Object.fromEntries(new URLSearchParams(buildExportQuery({ ...NO_FILTERS, ...filters }, { ...DEFAULT_FILE, ...file })));

describe("buildExportQuery", () => {
  it("ไม่ได้กรองส่งแค่สิ่งที่จะใส่ในไฟล์", () => {
    expect(query()).toEqual({ parts: "summary,students,sessions,grid,log", extra: "out,late,seen,source", sort: "code" });
  });

  it("ส่งตัวกรองครบทุกช่อง", () => {
    const text = buildExportQuery({
      students: ["66000001", "66000002"], rate: "below", percent: 75, minAbsent: 2, minLate: 1, minOut: 10,
      from: "2026-11-01", to: "2026-11-30", sessions: ["s1", "s2"], kind: "exam", days: [1, 3], rooms: ["ห้อง 1", "ห้อง 2, อาคาร 5"], results: ["late", "absent"], source: "camera",
    }, DEFAULT_FILE);
    expect(new URLSearchParams(text).getAll("rooms")).toEqual(["ห้อง 1", "ห้อง 2, อาคาร 5"]);
    expect(Object.fromEntries(new URLSearchParams(text))).toMatchObject({
      students: "66000001,66000002", rateBelow: "75", minAbsent: "2", minLate: "1", minOut: "10",
      startDate: "2026-11-01", endDate: "2026-11-30", sessions: "s1,s2", kind: "exam", days: "1,3", results: "late,absent", source: "camera",
    });
  });

  it("อัตราตั้งแต่กับต่ำกว่าส่งคนละชื่อ", () => {
    expect(query({ rate: "from", percent: 90 })).toMatchObject({ rateFrom: "90" });
    expect(query({ rate: "from", percent: 90 })).not.toHaveProperty("rateBelow");
  });

  it("CSV มีตารางเดียว ส่วนแผ่นเรียงตามไฟล์ไม่ใช่ตามที่กด", () => {
    expect(query({}, { format: "csv", table: "grid" }).parts).toBe("grid");
    expect(partsOf({ ...DEFAULT_FILE, parts: { xlsx: ["log", "summary"], pdf: [] } })).toEqual(["summary", "log"]);
  });
});

it("บอกตัวกรองเป็นข้อความสั้น", () => {
  const nameOf = (code: string) => `ชื่อ ${code}`;
  expect(describeFilters(NO_FILTERS, nameOf)).toEqual([]);
  expect(describeFilters({ ...NO_FILTERS, students: ["1"], rate: "below", percent: 80, days: [3, 1], results: ["late"], from: "2026-11-01", to: "2026-11-30" }, nameOf))
    .toEqual(["ชื่อ 1", "อัตราต่ำกว่า 80%", "1–30 พ.ย. 2569", "จันทร์", "พุธ", "สาย"]);
  // มีแค่วันเริ่มหรือวันจบ ต้องไม่อ่านเป็นวันเดียว
  expect(describeFilters({ ...NO_FILTERS, from: "2026-11-01" }, nameOf)).toEqual(["ตั้งแต่ 1 พ.ย. 2569"]);
  expect(describeFilters({ ...NO_FILTERS, to: "2026-11-30" }, nameOf)).toEqual(["ถึง 30 พ.ย. 2569"]);
});

it("ช่วงวันที่สำเร็จรูปนับวันนี้ด้วย", () => {
  expect(datePresets("2026-12-05").map(({ from, to }) => [from, to])).toEqual([["", ""], ["2026-11-29", "2026-12-05"], ["2026-11-06", "2026-12-05"], ["2026-12-01", "2026-12-05"]]);
});

it("บอกเหตุผลเมื่อยังส่งออกไม่ได้", () => {
  const preview = { students: 1, sessions: 1, rows: 0 } as ExportPreview;
  expect(exportProblem({ ...DEFAULT_FILE, parts: { xlsx: [], pdf: [] } }, preview)).toBe("เลือกอย่างน้อย 1 อย่างที่จะใส่ในไฟล์");
  expect(exportProblem(DEFAULT_FILE, { ...preview, students: 0 })).toBe("ไม่พบข้อมูลตามตัวกรองนี้");
  expect(exportProblem({ ...DEFAULT_FILE, format: "csv" }, preview)).toBe("ไม่พบข้อมูลตามตัวกรองนี้");
  expect(exportProblem(DEFAULT_FILE, preview)).toBe("");
  expect(exportProblem(DEFAULT_FILE, null)).toBe("");
});

it("บอกตัวกรองครบทุกช่องที่ตั้งไว้ ไฟล์ที่ส่งออกจะได้รู้ว่ากรองอะไรมา", () => {
  const all = { ...NO_FILTERS, students: ["1", "2"], rate: "from" as const, percent: 90, minAbsent: 2, minLate: 3, minOut: 15, sessions: ["a", "b", "c"], kind: "exam" as const, rooms: ["593"], source: "camera" as const };
  const said = describeFilters(all, String);
  expect(said.slice(0, 8)).toEqual(["นักศึกษา 2 คน", "อัตราตั้งแต่ 90%", "ขาดตั้งแต่ 2 ครั้ง", "สายตั้งแต่ 3 ครั้ง", "นอกห้องตั้งแต่ 15 นาที", "เลือก 3 คาบ", "คาบสอบ", "593"]);
  expect(said).toHaveLength(9);
  expect(describeFilters({ ...NO_FILTERS, kind: "class" }, String)).toEqual(["คาบเรียน"]);
});
