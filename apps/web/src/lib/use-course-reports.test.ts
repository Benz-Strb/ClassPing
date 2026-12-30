import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { closeAll, mount, startClock, wait } from "../testing/screen";
import { forgetAll } from "./memory";
import type { Course } from "./types";
import { useCourseReports } from "./use-course-reports";

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("./api", () => ({ apiGet: api.get }));
vi.mock("@/components/web-access", () => ({ useWebUser: () => ({ id: "ครู" }) }));
const courses = (...ids: string[]) => ids.map((id) => ({ id })) as Course[];
const idOf = (path: string) => /courses\/(.+)\/reports/.exec(path)![1];
let busy = 0, most = 0;
beforeEach(() => {
  startClock();
  forgetAll();
  busy = most = 0;
  api.get.mockReset().mockImplementation(async (path: string) => {
    most = Math.max(most, busy += 1);
    await new Promise((done) => setTimeout(done, 100));
    busy -= 1;
    if (idOf(path) === "พัง") throw new Error();
    return { of: idOf(path) };
  });
});
afterEach(() => { closeAll(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("โหลดทีละ 2 วิชาจนครบทุกวิชา วิชาที่โหลดไม่ได้เป็น null ไม่ทำให้วิชาอื่นค้าง", async () => {
  const { out } = await mount(useCourseReports, courses("a", "พัง", "c", "d", "e"));
  expect(api.get.mock.calls.map(([path]) => idOf(path))).toEqual(["a", "พัง"]);
  await wait(100);
  expect(out.current).toEqual({ reports: { a: { of: "a" }, พัง: null }, done: false });
  await wait(200);
  expect(out.current.done).toBe(true);
  expect(Object.keys(out.current.reports)).toEqual(["a", "พัง", "c", "d", "e"]);
  expect(most).toBe(2);
  expect(api.get).toHaveBeenCalledTimes(5);
});

it("รอบใหม่โหลดไม่ได้ ใช้รายงานเดิมต่อ", async () => {
  const first = await mount(useCourseReports, courses("a"));
  await wait(100);
  await first.unmount();
  api.get.mockRejectedValue(new Error());
  const { out } = await mount(useCourseReports, courses("a"));
  await wait(100);
  expect(out.current).toEqual({ reports: { a: { of: "a" } }, done: true });
});

it("ยังไม่รู้ว่ามีวิชาอะไรไม่เรียก API และยังไม่ถือว่าเสร็จ ไม่มีวิชาเลยถือว่าเสร็จ", async () => {
  const { out, update } = await mount(useCourseReports, null as Course[] | null);
  expect(out.current).toEqual({ reports: {}, done: false });
  await update([]);
  expect(out.current).toEqual({ reports: {}, done: true });
  expect(api.get).not.toHaveBeenCalled();
});

it("ออกจากหน้าไปแล้วไม่โหลดวิชาที่เหลือ", async () => {
  const page = await mount(useCourseReports, courses("a", "b", "c", "d"));
  await page.unmount();
  await wait(1000);
  expect(api.get).toHaveBeenCalledTimes(2);
});
