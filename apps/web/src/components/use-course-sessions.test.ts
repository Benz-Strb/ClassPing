import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forgetAll } from "@/lib/memory";
import type { SessionView } from "@/lib/types";
import { closeAll, mount, run, startClock, wait } from "../testing/screen";
import { defaultSession, useCourseSessions } from "./use-course-sessions";

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiGet: api.get }));
vi.mock("./web-access", () => ({ useWebUser: () => ({ id: "ครู" }) }));
const session = (day: string, from = "09:00", to = "12:00", more: Partial<SessionView> = {}) =>
  ({ id: `${day} ${from}`, startsAt: `${day}T${from}:00+07:00`, endsAt: `${day}T${to}:00+07:00`, cancelled: false, ...more }) as SessionView;
let saved: SessionView[] = [];
const days = (path: string) => /from=(.+)&to=(.+)/.exec(path)!.slice(1);
beforeEach(() => {
  startClock();
  forgetAll();
  api.get.mockReset().mockImplementation(async (path: string) => {
    const [from, to] = days(path);
    // เซิร์ฟเวอร์ไม่ได้สัญญาว่าเรียงมาให้
    return saved.filter(({ startsAt }) => startsAt.slice(0, 10) >= from && startsAt.slice(0, 10) <= to).reverse();
  });
});
afterEach(() => { closeAll(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const ids = (sessions: SessionView[] | null) => sessions?.map(({ id }) => id);

it("เปิดหน้าโหลดคาบรอบวันนี้ เรียงตามเวลา ช่วงไม่เกิน 31 วันตามที่ API ให้", async () => {
  saved = [session("2026-12-17"), session("2026-12-24"), session("2026-12-24", "13:00", "16:00")];
  const { out } = await mount(useCourseSessions, "c1");
  expect(api.get.mock.calls).toEqual([["/courses/c1/sessions?from=2026-11-30&to=2026-12-30"]]);
  expect(ids(out.current.sessions)).toEqual(["2026-12-17 09:00", "2026-12-24 09:00", "2026-12-24 13:00"]);
  expect(out.current.error).toBeNull();
});

it("ย้อนดูคาบเก่า ข้ามช่วงปิดเทอมได้ ช่วงที่ขอต่อกันไม่ขาดไม่ซ้อน แล้วต่อหน้ารายการเดิม", async () => {
  saved = [session("2026-10-08"), session("2026-10-15"), session("2026-12-24")];
  const { out } = await mount(useCourseSessions, "c1");
  let found: SessionView | null = null;
  await run(async () => { found = await out.current.loadEarlier(); });
  const asked = api.get.mock.calls.map(([path]) => days(path));
  expect(asked).toEqual([["2026-11-30", "2026-12-30"], ["2026-10-30", "2026-11-29"], ["2026-09-29", "2026-10-29"]]);
  expect(ids([found!])).toEqual(["2026-10-15 09:00"]);
  expect(ids(out.current.sessions)).toEqual(["2026-10-08 09:00", "2026-10-15 09:00", "2026-12-24 09:00"]);
  expect(out.current.noEarlier).toBe(false);
  // ย้อนต่อเริ่มจากที่ค้างไว้ หมดแล้วบอกว่าหมด ไม่ค้นไปเรื่อย ๆ
  await run(async () => { found = await out.current.loadEarlier(); });
  expect(found).toBeNull();
  expect(days(api.get.mock.calls[3][0])).toEqual(["2026-08-29", "2026-09-28"]);
  expect(api.get).toHaveBeenCalledTimes(3 + 4);
  expect(out.current.noEarlier).toBe(true);
  expect(ids(out.current.sessions)).toEqual(["2026-10-08 09:00", "2026-10-15 09:00", "2026-12-24 09:00"]);
});

it("กลับมาหน้าเดิมคาบเก่าที่ค้นไว้ยังอยู่", async () => {
  saved = [session("2026-11-12"), session("2026-12-24")];
  const first = await mount(useCourseSessions, "c1");
  await run(() => first.out.current.loadEarlier());
  await first.unmount();
  api.get.mockReturnValue(new Promise(() => {}));
  const { out } = await mount(useCourseSessions, "c1");
  expect(ids(out.current.sessions)).toEqual(["2026-11-12 09:00", "2026-12-24 09:00"]);
});

it("โหลดไม่ได้บอกข้อผิดพลาด ออกจากหน้าไปแล้วไม่เอาคำตอบที่มาทีหลัง", async () => {
  const cause = new Error("ต่อไม่ได้");
  api.get.mockRejectedValueOnce(cause);
  expect((await mount(useCourseSessions, "c1")).out.current.error).toBe(cause);
  let answer: (rows: SessionView[]) => void = () => {};
  api.get.mockReturnValueOnce(new Promise((done) => { answer = done; }));
  const page = await mount(useCourseSessions, "c2");
  await page.unmount();
  answer([session("2026-12-24")]);
  await wait();
  api.get.mockReturnValue(new Promise(() => {}));
  expect((await mount(useCourseSessions, "c2")).out.current.sessions).toBeNull();
});

it("เปิดคาบที่กำลังเรียนก่อน ไม่มีก็คาบล่าสุดที่จบ แล้วค่อยคาบถัดไป ข้ามคาบที่ยกเลิก", () => {
  const before = session("2026-12-17"), today = session("2026-12-24"), next = session("2026-12-31");
  expect(defaultSession([before, today, next])).toBe(today);
  vi.setSystemTime(new Date("2026-12-24T12:00:00+07:00"));
  expect(defaultSession([before, today, next])).toBe(today);
  vi.setSystemTime(new Date("2026-12-24T08:59:59+07:00"));
  expect(defaultSession([before, today, next])).toBe(before);
  expect(defaultSession([today, next])).toBe(today);
  vi.setSystemTime(new Date("2026-12-24T09:00:00+07:00"));
  const cancelled = { ...today, cancelled: true };
  expect(defaultSession([before, cancelled, next])).toBe(before);
  expect(defaultSession([cancelled])).toBe(cancelled);
  expect(defaultSession([])).toBeNull();
});
