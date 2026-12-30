import Constants from "expo-constants";
import { defaultErrorText } from "./errors";
import { expireResponses, forgetAll, FRESH_MS, reuse } from "./memory";
import { endSession } from "./session";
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

// ปกติเรียก API ผ่าน Metro (/api) ที่โหลดแอปมา ใช้ได้ทั้งในวง Wi-Fi และผ่าน tunnel
// ตั้ง EXPO_PUBLIC_API_URL เมื่ออยากชี้ไปที่อื่น
function apiUrl() {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  const host = Constants.expoConfig?.hostUri;
  if (!host) return "http://localhost:3001";
  // ผ่าน tunnel จะไม่มีพอร์ตและเป็น https
  return `${host.includes(":") ? "http" : "https"}://${host}/api`;
}

const API_URL = apiUrl();
const TIMEOUT_MS = 20_000;

// เรียก API ของ ClassPing พร้อมแนบ token ของคนที่ login อยู่ (แบบเดียวกับฝั่งเว็บ)
export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = TIMEOUT_MS,
): Promise<T> {
  const method = init.method?.toUpperCase() ?? "GET";
  if (method === "GET") return request<T>(path, init, timeoutMs);
  try {
    const result = await request<T>(path, init, timeoutMs);
    // ลบแล้วไม่ให้ของที่ลบยังโผล่ในหน้าอื่น
    if (method === "DELETE") forgetAll();
    return result;
  } finally {
    // ไม่สำเร็จก็ล้าง เพราะเซิร์ฟเวอร์อาจบันทึกไปแล้วแต่คำตอบมาไม่ถึง
    expireResponses();
  }
}

// บอกเซิร์ฟเวอร์เรื่องที่ไม่กระทบข้อมูลบนจอ ของที่โหลดไว้ยังใช้ต่อได้ ไม่ต้องล้าง
export const apiQuiet = <T>(path: string, init: RequestInit, timeoutMs = TIMEOUT_MS) => request<T>(path, init, timeoutMs);

// โหลดข้อมูลมาแสดง ถ้าเพิ่งโหลดไปไม่เกิน freshMs ใช้ของเดิม ไม่เรียก API ซ้ำ
export function apiGet<T>(path: string, freshMs = FRESH_MS): Promise<T> {
  return reuse(path, freshMs, () => apiFetch<T>(path));
}

async function request<T>(path: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const { data, error } = await supabase.auth.getSession();
  // ต่ออายุ token ไม่ได้เพราะเน็ตหลุด ยังเข้าสู่ระบบอยู่ ไม่ใช่หมดสิทธิ์
  if (error?.name === "AuthRetryableFetchError") {
    throw new ApiError(0, "NETWORK", "ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่");
  }
  const token = data.session?.access_token;

  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  // FormData ต้องให้ fetch ใส่ boundary เอง
  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  // เน็ตค้างกลางทางจะได้ไม่รอไปตลอด
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  let body;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
    // เนื้อหาคำตอบก็ค้างหรือขาดกลางทางได้ มีแต่คำตอบที่ไม่ใช่ JSON เท่านั้นที่ถือว่าเซิร์ฟเวอร์ตอบผิด
    body = await res.json().catch((cause: unknown) => {
      if (cause instanceof SyntaxError) return null;
      throw cause;
    });
  } catch {
    throw new ApiError(0, "NETWORK", "ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่");
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const failure = new ApiError(
      res.status,
      body?.error?.code ?? "HTTP_ERROR",
      body?.error?.message ?? defaultErrorText(res.status),
    );
    // หมดสิทธิ์ใช้งานแล้ว ทุกหน้าต้องกลับไปเข้าสู่ระบบใหม่
    if (res.status === 401 && failure.code === "UNAUTHORIZED") await endSession(failure.message);
    throw failure;
  }
  if (!body || typeof body !== "object" || !("data" in body)) {
    throw new ApiError(res.status, "INVALID_RESPONSE", "เซิร์ฟเวอร์ตอบข้อมูลไม่ถูกต้อง ลองใหม่");
  }
  return body.data as T;
}
