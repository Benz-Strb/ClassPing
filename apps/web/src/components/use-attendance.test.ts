import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forgetAll } from "@/lib/memory";
import type { SessionAttendance } from "@/lib/types";
import { closeAll, mount, run, startClock, wait } from "../testing/screen";
import { useAttendance, useRegisteredFaces } from "./use-attendance";

const api = vi.hoisted(() => ({ fetch: vi.fn(), get: vi.fn() }));
vi.mock("@/lib/api", () => ({
  apiFetch: api.fetch, apiGet: api.get,
  ApiError: class extends Error { constructor(public status: number, public code: string, message: string) { super(message); } },
}));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { signOut: async () => ({}) } } }));
vi.mock("next/navigation", () => { const router = { replace() {} }; return { useRouter: () => router }; });
vi.mock("./web-access", () => ({ useWebUser: () => ({ id: "ครู" }) }));

const { ApiError } = await import("@/lib/api");
const page = { visibilityState: "visible" };
const seen = (mark: string, status = "live") => ({ session: { status }, mark }) as unknown as SessionAttendance;
const markOf = (data: SessionAttendance | null) => (data as unknown as { mark: string } | null)?.mark ?? null;
beforeEach(() => {
  startClock();
  forgetAll();
  page.visibilityState = "visible";
  vi.stubGlobal("document", page);
  api.fetch.mockReset().mockImplementation(async () => seen(`รอบ ${api.fetch.mock.calls.length}`));
  api.get.mockReset();
});
afterEach(() => { closeAll(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("ดึงผลใหม่ทุก 5 วินาที ซ่อนแท็บไว้ไม่ดึง ออกจากหน้าแล้วหยุด", async () => {
  const { out, unmount } = await mount(useAttendance, "s1");
  expect(api.fetch.mock.calls).toEqual([["/sessions/s1/attendance"]]);
  await wait(4999);
  expect(api.fetch).toHaveBeenCalledTimes(1);
  await wait(1);
  expect(markOf(out.current.data)).toBe("รอบ 2");
  page.visibilityState = "hidden";
  await wait(20_000);
  expect(api.fetch).toHaveBeenCalledTimes(2);
  page.visibilityState = "visible";
  await wait(5000);
  expect(api.fetch).toHaveBeenCalledTimes(3);
  await unmount();
  await wait(60_000);
  expect(api.fetch).toHaveBeenCalledTimes(3);
});

it("คาบจบแล้วเหลือดึงทุก 4 นาที พอให้ลิงก์รูปไม่หมดอายุ", async () => {
  api.fetch.mockImplementation(async () => seen("จบ", "ended"));
  await mount(useAttendance, "s1");
  await wait(4 * 60_000 - 1);
  expect(api.fetch).toHaveBeenCalledTimes(1);
  await wait(1);
  expect(api.fetch).toHaveBeenCalledTimes(2);
});

it("ไม่มีสิทธิ์ดูคาบนี้บอกแล้วเลิกถาม ส่วนเน็ตหลุดลองต่อจนได้", async () => {
  api.fetch.mockRejectedValueOnce(new ApiError(0, "NETWORK", "ต่อเซิร์ฟเวอร์ไม่ได้"));
  const { out } = await mount(useAttendance, "s1");
  expect(out.current.error).toBe("ต่อเซิร์ฟเวอร์ไม่ได้");
  await wait(5000);
  expect(out.current.error).toBeNull();
  api.fetch.mockRejectedValue(new ApiError(403, "FORBIDDEN", "ไม่มีสิทธิ์"));
  await wait(5000);
  expect(out.current.error).toBe("ไม่มีสิทธิ์");
  await wait(60_000);
  expect(api.fetch).toHaveBeenCalledTimes(3);
});

it("ผลที่ขอไว้ก่อนกดแก้มาถึงทีหลัง ไม่ทับสิ่งที่เพิ่งแก้", async () => {
  const { out } = await mount(useAttendance, "s1");
  let late: (data: SessionAttendance) => void = () => {};
  api.fetch.mockReturnValueOnce(new Promise((done) => { late = done; }));
  await wait(5000);
  let saved: (data: SessionAttendance) => void = () => {};
  api.fetch.mockReturnValueOnce(new Promise((done) => { saved = done; }));
  await run(() => { void out.current.setStatus("66000001", "present"); });
  expect(out.current.busy).toBe(true);
  expect(api.fetch).toHaveBeenLastCalledWith("/sessions/s1/attendance/66000001", { method: "PATCH", body: JSON.stringify({ status: "present" }) });
  await run(() => saved(seen("แก้แล้ว")));
  expect([markOf(out.current.data), out.current.busy]).toEqual(["แก้แล้ว", false]);
  await run(() => late(seen("ของเก่า")));
  expect(markOf(out.current.data)).toBe("แก้แล้ว");
});

it("กดแก้ไม่สำเร็จข้อความค้างให้อ่าน แม้รอบดึงถัดไปจะสำเร็จ กดใหม่แล้วข้อความเดิมหาย", async () => {
  const { out } = await mount(useAttendance, "s1");
  api.fetch.mockRejectedValueOnce(new ApiError(400, "BAD", "แก้ไม่ได้"));
  await run(() => out.current.review("66000001", { action: "confirm" } as never));
  expect(api.fetch).toHaveBeenLastCalledWith("/sessions/s1/attendance/66000001/review", { method: "POST", body: JSON.stringify({ action: "confirm" }) });
  expect([out.current.error, out.current.busy]).toEqual(["แก้ไม่ได้", false]);
  await wait(5000);
  expect(out.current.error).toBe("แก้ไม่ได้");
  await run(() => out.current.setStatus("66000001", "late"));
  expect(out.current.error).toBeNull();
});

it("คนอื่นตรวจไปก่อนแล้ว ดึงข้อมูลใหม่ทันที ข้อผิดพลาดอื่นไม่ต้อง", async () => {
  const { out } = await mount(useAttendance, "s1");
  api.fetch.mockRejectedValueOnce(new ApiError(409, "NOT_PENDING", "ตรวจไปแล้ว"));
  let result: unknown;
  await run(async () => { result = await out.current.saveTrip("t1", "2026-12-24T10:00:00Z"); });
  expect(result).toEqual({ ok: false, error: "ตรวจไปแล้ว" });
  // หน้าต่างแก้เวลาแสดงข้อความเอง หน้าหลักไม่ขึ้นซ้ำ
  expect(out.current.error).toBeNull();
  expect(api.fetch).toHaveBeenCalledTimes(3);
  api.fetch.mockRejectedValueOnce(new ApiError(400, "BAD", "เวลาไม่ถูก"));
  await run(() => out.current.deleteTrip("t1"));
  expect(api.fetch).toHaveBeenCalledTimes(4);
  expect(api.fetch).toHaveBeenLastCalledWith("/sessions/s1/trips/t1", { method: "DELETE" });
});

it("รูปขึ้นไม่ได้หลายรูปพร้อมกัน ดึงใหม่ครั้งเดียวใน 30 วินาที", async () => {
  api.fetch.mockImplementation(async () => seen("จบ", "ended"));
  const { out } = await mount(useAttendance, "s1");
  await run(() => { out.current.reloadImages(); out.current.reloadImages(); });
  expect(api.fetch).toHaveBeenCalledTimes(2);
  await wait(29_999);
  await run(() => out.current.reloadImages());
  expect(api.fetch).toHaveBeenCalledTimes(2);
  await wait(1);
  await run(() => out.current.reloadImages());
  expect(api.fetch).toHaveBeenCalledTimes(3);
});

it("รูปที่ลงทะเบียนไว้โหลดเมื่อมีคนให้ตรวจ และโหลดใหม่ก่อนลิงก์หมดอายุ", async () => {
  api.get.mockResolvedValue([{ studentCode: "1", faceImageUrl: "/a" }, { studentCode: "2", faceImageUrl: null }]);
  const { out, update, unmount } = await mount((needed: boolean) => useRegisteredFaces("c1", needed), false as boolean);
  expect(api.get).not.toHaveBeenCalled();
  await update(true);
  expect(out.current).toEqual({ 1: "/a" });
  api.get.mockRejectedValueOnce(new Error());
  await wait(8 * 60_000);
  expect(api.get).toHaveBeenCalledTimes(2);
  expect(out.current).toEqual({ 1: "/a" });
  await unmount();
  await wait(60 * 60_000);
  expect(api.get).toHaveBeenCalledTimes(2);
});

it("ยังไม่รู้ว่าเป็นวิชาไหน ไม่โหลดรูป", async () => {
  await mount((course: string | null) => useRegisteredFaces(course, true), null);
  expect(api.get).not.toHaveBeenCalled();
});
