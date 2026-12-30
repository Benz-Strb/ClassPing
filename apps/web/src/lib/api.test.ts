import { afterEach, expect, it, vi } from "vitest";
import { ApiError, apiFetch } from "./api";

const session = vi.hoisted(() => ({ current: null as { access_token: string } | null }));
vi.mock("./supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: session.current } }) } },
}));

afterEach(() => { session.current = null; vi.unstubAllGlobals(); });

it("แปลงเครือข่ายล้มเหลวเป็น ApiError กลางโดยไม่เผยรายละเอียดภายใน", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("private internal address")));
  const result = apiFetch("/courses");
  await expect(result).rejects.toBeInstanceOf(ApiError);
  await expect(result).rejects.toMatchObject({ status: 0, code: "NETWORK", message: "ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง" });
});

it("ตอบกลับที่ไม่ใช่ JSON ต้องเป็น ApiError ไม่ใช่ TypeError", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => { throw new SyntaxError(); } }));
  await expect(apiFetch("/me")).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
});

it("ส่ง FormData โดยให้ browser กำหนด multipart boundary", async () => {
  const fetchMock = vi.fn(async () => ({
    ok: true,
    json: async () => ({ data: { id: "leave-1" } }),
  }));
  vi.stubGlobal("fetch", fetchMock);
  const form = new FormData();
  form.set("evidence", new Blob(["test"]), "leave.txt");
  await apiFetch("/leave-requests", { method: "POST", body: form });
  const init = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(new Headers(init[1].headers).has("Content-Type")).toBe(false);
  expect(init[1].body).toBe(form);
});

it("เก็บรหัสและข้อความผิดพลาดจากเซิร์ฟเวอร์ไว้ให้หน้าเลือกแสดง", async () => {
  const reply = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body }));
  reply(409, { error: { code: "ROOM_CONFLICT", message: "ห้องนี้มีคาบอื่นแล้ว" } });
  await expect(apiFetch("/exams")).rejects.toMatchObject({ status: 409, code: "ROOM_CONFLICT", message: "ห้องนี้มีคาบอื่นแล้ว" });
  reply(502, null);
  await expect(apiFetch("/exams")).rejects.toMatchObject({ status: 502, code: "HTTP_ERROR" });
  for (const body of [{}, "ok"]) {
    reply(200, body);
    await expect(apiFetch("/exams")).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  }
});

it("แนบ token ของคนที่เข้าสู่ระบบอยู่", async () => {
  const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ data: null }));
  vi.stubGlobal("fetch", fetchMock);
  await apiFetch("/me");
  session.current = { access_token: "token-1" };
  await apiFetch("/me", { method: "PUT", body: "{}" });
  const headers = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers));
  expect(headers.map((value) => value.get("Authorization"))).toEqual([null, "Bearer token-1"]);
  expect(headers.map((value) => value.get("Content-Type"))).toEqual([null, "application/json"]);
});
