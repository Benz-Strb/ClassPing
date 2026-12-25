import type { useRouter } from "next/navigation";
import { ApiError } from "./api";
import { supabase } from "./supabase";

let reason = "";

// หน้าที่ต้องไปหลังออกจากระบบ ถ้าระบบเป็นคนให้ออกจะบอกเหตุผลด้วย
export function loginPath(): string {
  return reason ? `/login?error=${encodeURIComponent(reason)}` : "/login";
}

export async function handleApiError(
  error: unknown,
  router: ReturnType<typeof useRouter>,
): Promise<string | null> {
  if (error instanceof ApiError) {
    const signOut =
      error.status === 401 ||
      error.code === "DOMAIN_NOT_ALLOWED" ||
      error.code === "PROVIDER_NOT_ALLOWED";
    if (signOut) {
      // WebAccess พาไปหน้าเข้าสู่ระบบทันทีที่ออก จึงต้องจำเหตุผลไว้ก่อน
      reason = error.message;
      await supabase.auth.signOut({ scope: "local" });
      router.replace(loginPath());
      return null;
    }
    return error.message;
  }
  return "โหลดข้อมูลไม่ได้ ลองใหม่อีกครั้ง";
}
