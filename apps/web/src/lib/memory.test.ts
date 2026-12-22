import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiFetch, apiGet } from "./api";
import { forgetAll, PHOTO_LINK_MS, recall, remember } from "./memory";

vi.mock("./supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null } }) } },
}));

const reply = (data: unknown) => ({ ok: true, status: 200, json: async () => ({ data }) });
const fetchMock = vi.fn();
beforeEach(() => { vi.useFakeTimers(); forgetAll(); fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("ไม่เรียก API ซ้ำใน 30 วินาที และคำขอเดียวกันพร้อมกันยิงครั้งเดียว", async () => {
  fetchMock.mockResolvedValueOnce(reply(1)).mockResolvedValueOnce(reply(2));
  expect(await Promise.all([apiGet("/courses"), apiGet("/courses")])).toEqual([1, 1]);
  expect(await apiGet("/courses")).toBe(1);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(31_000);
  expect(await apiGet("/courses")).toBe(2);
});

it("แก้ข้อมูลแล้วครั้งต่อไปถามเซิร์ฟเวอร์ใหม่ แม้การแก้จะไม่สำเร็จ", async () => {
  fetchMock.mockResolvedValueOnce(reply("เก่า")).mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce(reply("ใหม่"));
  await apiGet("/courses");
  await expect(apiFetch("/courses", { method: "POST" })).rejects.toMatchObject({ code: "NETWORK" });
  expect(await apiGet("/courses")).toBe("ใหม่");
});

it("คำตอบที่เริ่มโหลดก่อนการแก้ ไม่ถูกเก็บไว้ใช้ต่อ", async () => {
  let finish: (value: unknown) => void = () => {};
  fetchMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce(reply(null)).mockResolvedValueOnce(reply("ใหม่"));
  const late = apiGet("/courses");
  await vi.advanceTimersByTimeAsync(0);
  await apiFetch("/courses/1", { method: "PATCH" });
  finish(reply("เก่า"));
  await late;
  expect(await apiGet("/courses")).toBe("ใหม่");
});

it("ลบแล้วหน้าอื่นไม่เอาของเดิมมาแสดง แต่แก้อย่างอื่นยังแสดงได้", async () => {
  fetchMock.mockResolvedValue(reply(null));
  remember("u:courses", ["CS101"]);
  await apiFetch("/courses/1", { method: "PATCH" });
  expect(recall("u:courses")).toEqual(["CS101"]);
  await apiFetch("/courses/1", { method: "DELETE" });
  expect(recall("u:courses")).toBeNull();
});

it("ข้อมูลที่มีลิงก์รูปไม่ถูกต่ออายุจากการเปิดดูซ้ำ", () => {
  const roster = [{ studentCode: "1" }];
  remember("u:students:1", roster);
  vi.advanceTimersByTime(PHOTO_LINK_MS - 1000);
  remember("u:students:1", recall("u:students:1", PHOTO_LINK_MS));
  vi.advanceTimersByTime(2000);
  expect(recall("u:students:1", PHOTO_LINK_MS)).toBeNull();
});
