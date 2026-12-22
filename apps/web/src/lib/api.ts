import { expireResponses, forgetAll, FRESH_MS, reuse } from "./memory";
import { supabase } from "./supabase";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

// เรียก API ของ ClassPing พร้อมแนบ token ของคนที่ login อยู่
// สำเร็จคืนค่าใน data, ไม่สำเร็จ throw ApiError ที่มี code ให้เช็กต่อ
export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const method = init.method?.toUpperCase() ?? "GET";
  if (method === "GET") return request<T>(path, init);
  try {
    const result = await request<T>(path, init);
    // ลบแล้วไม่ให้ของที่ลบยังโผล่ในหน้าอื่น
    if (method === "DELETE") forgetAll();
    return result;
  } finally {
    // ไม่สำเร็จก็ล้าง เพราะเซิร์ฟเวอร์อาจบันทึกไปแล้วแต่คำตอบมาไม่ถึง
    expireResponses();
  }
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;

  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, "NETWORK", "ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง");
  }
  const body = await res.json().catch(() => null);

  if (!res.ok) {
    throw new ApiError(
      res.status,
      body?.error?.code ?? "HTTP_ERROR",
      body?.error?.message ?? "เรียกระบบไม่สำเร็จ",
    );
  }
  if (!body || typeof body !== "object" || !("data" in body)) {
    throw new ApiError(res.status, "INVALID_RESPONSE", "เซิร์ฟเวอร์ตอบข้อมูลไม่ถูกต้อง ลองใหม่อีกครั้ง");
  }
  return body.data as T;
}

// โหลดข้อมูลมาแสดง ถ้าเพิ่งโหลดไปไม่เกิน freshMs ใช้ของเดิม ไม่เรียก API ซ้ำ
// ผลเช็กชื่อ ภาพสด และลิงก์ชั่วคราวให้ใช้ apiFetch
export function apiGet<T>(path: string, freshMs = FRESH_MS): Promise<T> {
  return reuse(path, freshMs, () => apiFetch<T>(path));
}
