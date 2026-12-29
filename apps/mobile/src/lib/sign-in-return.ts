import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import { loginErrorMessage } from './errors';
import { savedSession } from './session';
import { AUTH_STORAGE_KEY, supabase } from './supabase';

export const GOOGLE_PARAMS = { hd: 'dpu.ac.th', prompt: 'select_account' };

// ลิงก์ที่ Google พากลับมาที่แอป ไม่ใช่ลิงก์นี้คืน null
function readReturn(url: string | null | undefined): { code: string | null; reason: string | null } | null {
  if (!url || !/\/auth\/callback\/?([?#]|$)/.test(url)) return null;
  const params = new URLSearchParams(url.split(/[?#]/).slice(1).join('&'));
  return { code: params.get('code'), reason: params.get('error_description') };
}

const pendingSecret = () => AsyncStorage.getItem(`${AUTH_STORAGE_KEY}-code-verifier`);

// Supabase ให้เวลาหน้า Google 5 นาที เผื่อเวลาให้คนเลือกบัญชีด้วย
const REUSE_MS = 2 * 60_000;
let round: { url: string; redirectTo: string; at: number } | null = null;

// กดซ้ำทั้งที่แท็บเก่ายังค้างให้ใช้รอบเดิม ถ้าออกรอบใหม่ แท็บเก่าจะใช้ไม่ได้ทันที
export async function openSignIn(redirectTo: string): Promise<string> {
  if (round?.redirectTo === redirectTo && Date.now() - round.at < REUSE_MS && (await pendingSecret())) return round.url;
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true, queryParams: GOOGLE_PARAMS },
  });
  if (error || !data.url) throw error ?? new Error('เปิดหน้า Google ไม่ได้');
  round = { url: data.url, redirectTo, at: Date.now() };
  return data.url;
}

// รหัสหนึ่งอันแลกได้ครั้งเดียว ใครมาขอซ้ำได้ผลของรอบแรก
const jobs = new Map<string, Promise<void>>();

export async function finishSignIn(url: string): Promise<void> {
  const back = readReturn(url);
  round = null;
  if (!back?.code) throw new Error(back?.reason ?? 'เข้าสู่ระบบไม่สำเร็จ');
  let job = jobs.get(back.code);
  if (!job) {
    job = supabase.auth.exchangeCodeForSession(back.code).then(({ error }) => { if (error) throw error; });
    jobs.set(back.code, job);
  }
  // สำเร็จแล้ว App เปลี่ยนไปหน้า Me เองผ่าน onAuthStateChange
  return job;
}

interface Watcher {
  onStart: () => void;
  onEnd: (message: string | null) => void;
}

// ระหว่างอยู่หน้า Google แอปอาจถูกเครื่องปิดทิ้ง หรือผู้ใช้สลับกลับมาดูก่อน หน้าเข้าสู่ระบบจึงเลิกรอไปแล้ว
// รหัสที่ตามมาทีหลังต้องยังใช้ได้ ไม่งั้นเลือกบัญชีแล้วกลับมาเจอหน้าเข้าสู่ระบบเหมือนเดิม
export function watchSignInReturn({ onStart, onEnd }: Watcher): () => void {
  let active = true;

  async function accept(url: string | null | undefined) {
    const code = readReturn(url)?.code;
    if (!url || !code) return;
    // ไม่ได้กดเข้าสู่ระบบค้างไว้ แปลว่าเป็นลิงก์เก่าที่ใช้ไปแล้ว
    if (!jobs.has(code) && !(await pendingSecret())) return;
    if (!active) return;
    onStart();
    const message = await finishSignIn(url).then(() => null, loginErrorMessage);
    if (active) onEnd(message);
  }

  const subscription = Linking.addEventListener('url', ({ url }) => void accept(url).catch(() => undefined));
  void (async () => {
    const url = await Linking.getInitialURL();
    if (readReturn(url)?.code && !(await savedSession())) await accept(url);
  })().catch(() => undefined);
  return () => { active = false; subscription.remove(); };
}
