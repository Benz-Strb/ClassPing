import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Session } from "@supabase/supabase-js";
import { AUTH_STORAGE_KEY, supabase } from "./supabase";

// เปิดแอปตอนไม่มีเน็ตและ token หมดอายุ ยังเป็นคนเดิมอยู่ หน้าแรกจะบอกให้ลองใหม่เอง
export async function savedSession(): Promise<Session | null> {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error?.name !== "AuthRetryableFetchError") return data.session;
    const stored = JSON.parse(await AsyncStorage.getItem(AUTH_STORAGE_KEY) ?? "null") as Session | null;
    return stored?.user ? stored : null;
  } catch {
    return null;
  }
}

type Listener = (message: string | null) => void;
let listener: Listener = () => undefined;

// App รอฟังตรงนี้เพื่อกลับหน้าเข้าสู่ระบบ message คือเหตุผลที่จะบอกผู้ใช้
export function onSessionEnded(next: Listener): () => void {
  listener = next;
  return () => { if (listener === next) listener = () => undefined; };
}

// ออกจากระบบเฉพาะเครื่องนี้ ต่อเน็ตไม่ได้ก็ต้องออกได้
export async function endSession(message: string | null = null): Promise<void> {
  const failed = await supabase.auth
    .signOut({ scope: "local" })
    .then(({ error }) => !!error, () => true);
  if (failed) await AsyncStorage.removeItem(AUTH_STORAGE_KEY).catch(() => undefined);
  listener(message);
}
