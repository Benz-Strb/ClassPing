import { beforeEach, expect, it, vi } from "vitest";

const signOut = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("./supabase", () => ({ supabase: { auth: { signOut } } }));

const load = async () => {
  const router = { replace: vi.fn() };
  const { handleApiError, loginPath } = await import("./auth-error");
  const { ApiError } = await import("./api");
  return { router, loginPath, ApiError, handle: (error: unknown) => handleApiError(error, router as never) };
};

beforeEach(() => {
  vi.resetModules();
  signOut.mockClear();
});

it.each([
  [401, "UNAUTHORIZED"],
  [403, "DOMAIN_NOT_ALLOWED"],
  [403, "PROVIDER_NOT_ALLOWED"],
])("%i %s ออกจากระบบเฉพาะเครื่องนี้ แล้วบอกเหตุผลที่หน้าเข้าสู่ระบบ", async (status, code) => {
  const { router, loginPath, ApiError, handle } = await load();
  // เหตุผลต้องพร้อมก่อนออก เพราะพอออกแล้วหน้าเว็บย้ายทันที
  let atSignOut = "";
  signOut.mockImplementationOnce(async () => void (atSignOut = loginPath()));
  expect(await handle(new ApiError(status, code, "ใช้อีเมลมหาวิทยาลัย"))).toBeNull();
  const path = `/login?error=${encodeURIComponent("ใช้อีเมลมหาวิทยาลัย")}`;
  expect(atSignOut).toBe(path);
  expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(router.replace).toHaveBeenCalledWith(path);
});

it("ปัญหาอื่นไม่ออกจากระบบ", async () => {
  const { router, loginPath, ApiError, handle } = await load();
  expect(await handle(new ApiError(403, "FORBIDDEN", "ไม่มีสิทธิ์"))).toBe("ไม่มีสิทธิ์");
  expect(await handle(new TypeError("fetch failed"))).toBe("โหลดข้อมูลไม่ได้ ลองใหม่อีกครั้ง");
  expect(signOut).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
  expect(loginPath()).toBe("/login");
});
