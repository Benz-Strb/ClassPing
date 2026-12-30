import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forgetAll, REPORT_FRESH_MS } from "@/lib/memory";
import { closeAll, mount, run, startClock } from "../testing/screen";
import { useExamRights } from "./use-exam-rights";

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiGet: api.get }));
vi.mock("@/lib/auth-error", () => ({ handleApiError: async (error: Error) => error.message }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("./web-access", () => ({ useWebUser: () => ({ id: "ครู" }) }));
const router = {};
const rights = (count: number) => ({ max: 3, exams: [{ sessionId: "e1", students: [{ studentCode: "66000001", fullName: null, count }] }] });
const use = ({ course = "c1", wanted = true, version = 0 }) => useExamRights(course, wanted, version);
beforeEach(() => { startClock(); forgetAll(); api.get.mockReset(); });
afterEach(() => { closeAll(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("ไม่ต้องใช้ไม่ถาม พอต้องใช้ถามครั้งเดียว", async () => {
  api.get.mockResolvedValue(rights(4));
  const { out, update } = await mount(use, { wanted: false });
  expect(api.get).not.toHaveBeenCalled();
  expect(out.current).toEqual({ rights: null, error: null });
  await update({ wanted: true });
  expect(api.get.mock.calls).toEqual([["/courses/c1/reports/exam-rights", REPORT_FRESH_MS]]);
  expect(out.current).toEqual({ rights: rights(4), error: null });
  // วาดหน้าใหม่ไม่ถามซ้ำ เลิกจำกัดแล้วไม่เอารายชื่อเดิมมาแสดง
  await update({ wanted: true });
  expect(api.get).toHaveBeenCalledTimes(1);
  await update({ wanted: false });
  expect(out.current.rights).toBeNull();
});

it("แก้คาบสอบแล้วถามใหม่ โหลดไม่ได้บอกและยังเก็บรายชื่อเดิมไว้ โหลดได้แล้วข้อความหาย", async () => {
  api.get.mockResolvedValueOnce(rights(4)).mockRejectedValueOnce(new Error("ลองใหม่")).mockResolvedValueOnce(rights(5));
  const { out, update } = await mount(use, { version: 0 });
  await update({ version: 1 });
  expect(out.current).toEqual({ rights: rights(4), error: "ลองใหม่" });
  await update({ version: 2 });
  expect(out.current).toEqual({ rights: rights(5), error: null });
});

it("เปลี่ยนวิชาระหว่างรอ คำตอบของวิชาเดิมไม่ขึ้นในวิชาใหม่", async () => {
  let answer: (value: unknown) => void = () => {};
  api.get.mockImplementationOnce(() => new Promise((done) => { answer = done; })).mockReturnValueOnce(new Promise(() => {}));
  const { out, update } = await mount(use, { course: "c1" });
  await update({ course: "c2" });
  await run(() => answer(rights(9)));
  expect(out.current.rights).toBeNull();
});
