import AsyncStorage from "@react-native-async-storage/async-storage";
import { AUTH_STORAGE_KEY, supabase } from "./supabase";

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
