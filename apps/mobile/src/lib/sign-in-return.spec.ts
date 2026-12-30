import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
const linking = { initial: null as string | null, listeners: new Set<(event: { url: string }) => void>() };
const exchange = vi.fn();
const authorize = vi.fn();
const savedSession = vi.fn();

vi.mock('react-native', () => ({
  Linking: {
    getInitialURL: async () => linking.initial,
    addEventListener: (_: string, listener: (event: { url: string }) => void) => {
      linking.listeners.add(listener);
      return { remove: () => linking.listeners.delete(listener) };
    },
  },
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async (key: string) => store.get(key) ?? null },
}));
vi.mock('./supabase', () => ({
  AUTH_STORAGE_KEY: 'auth',
  supabase: { auth: { exchangeCodeForSession: (code: string) => exchange(code), signInWithOAuth: (options: unknown) => authorize(options) } },
}));
vi.mock('./session', () => ({ savedSession: () => savedSession() }));

const BACK = 'exp://abc.trycloudflare.com/--/auth/callback';
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const comeBack = (url: string) => linking.listeners.forEach((listener) => listener({ url }));

async function load() {
  vi.resetModules();
  return import('./sign-in-return');
}
function screen() {
  return { onStart: vi.fn(), onEnd: vi.fn() };
}

beforeEach(() => {
  store.clear();
  store.set('auth-code-verifier', '"secret"');
  linking.initial = null;
  linking.listeners.clear();
  exchange.mockReset().mockResolvedValue({ error: null });
  savedSession.mockReset().mockResolvedValue(null);
  let round = 0;
  authorize.mockReset().mockImplementation(async () => {
    store.set('auth-code-verifier', `"secret${++round}"`);
    return { data: { url: `https://auth.test/authorize?round=${round}` }, error: null };
  });
});

describe('กลับมาจากหน้า Google', () => {
  it('แอปถูกปิดระหว่างอยู่หน้า Google เปิดใหม่แล้วเข้าสู่ระบบต่อได้เลย', async () => {
    const { watchSignInReturn } = await load();
    linking.initial = `${BACK}?code=one`;
    const page = screen();
    watchSignInReturn(page);
    await settle();
    expect(exchange).toHaveBeenCalledExactlyOnceWith('one');
    expect(page.onStart).toHaveBeenCalledOnce();
    expect(page.onEnd).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('แอปเลิกรอไปแล้ว ลิงก์ที่ตามมาทีหลังยังใช้เข้าสู่ระบบได้', async () => {
    const { watchSignInReturn } = await load();
    const page = screen();
    watchSignInReturn(page);
    await settle();
    expect(page.onStart).not.toHaveBeenCalled();
    comeBack(`${BACK}?code=late`);
    await settle();
    expect(exchange).toHaveBeenCalledExactlyOnceWith('late');
    expect(page.onEnd).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('หน้าเข้าสู่ระบบกับตัวรอลิงก์ได้รหัสเดียวกัน แลกแค่ครั้งเดียว', async () => {
    const { finishSignIn, watchSignInReturn } = await load();
    const page = screen();
    watchSignInReturn(page);
    await settle();
    comeBack(`${BACK}?code=same`);
    await finishSignIn(`${BACK}?code=same`);
    await settle();
    expect(exchange).toHaveBeenCalledOnce();
    expect(page.onEnd).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('ลิงก์แบบแอปจริงก็ใช้ได้ ลิงก์อื่นไม่ยุ่ง', async () => {
    const { finishSignIn, watchSignInReturn } = await load();
    const page = screen();
    watchSignInReturn(page);
    await settle();
    comeBack('exp://abc.trycloudflare.com/--/courses?code=x');
    comeBack('exp://abc.trycloudflare.com');
    await settle();
    expect(exchange).not.toHaveBeenCalled();
    expect(page.onStart).not.toHaveBeenCalled();
    await finishSignIn('classping://auth/callback?code=real');
    expect(exchange).toHaveBeenCalledExactlyOnceWith('real');
  });

  it('เข้าสู่ระบบอยู่แล้ว หรือไม่ได้กดเข้าสู่ระบบค้างไว้ ไม่เอาลิงก์เก่ามาใช้ซ้ำ', async () => {
    linking.initial = `${BACK}?code=old`;
    savedSession.mockResolvedValue({ user: { id: 'u' } });
    const signedIn = screen();
    (await load()).watchSignInReturn(signedIn);
    await settle();
    savedSession.mockResolvedValue(null);
    store.clear();
    const idle = screen();
    (await load()).watchSignInReturn(idle);
    await settle();
    expect(exchange).not.toHaveBeenCalled();
    expect(signedIn.onStart).not.toHaveBeenCalled();
    expect(idle.onStart).not.toHaveBeenCalled();
  });

  it('แลกรหัสไม่สำเร็จ บอกเหตุผลเป็นข้อความของแอป', async () => {
    const { watchSignInReturn } = await load();
    exchange.mockResolvedValue({ error: Object.assign(new Error('invalid flow state'), { name: 'AuthApiError' }) });
    const page = screen();
    watchSignInReturn(page);
    await settle();
    comeBack(`${BACK}?code=bad`);
    await settle();
    expect(page.onEnd).toHaveBeenCalledExactlyOnceWith('เข้าสู่ระบบไม่สำเร็จ');
  });

  it('กดยกเลิกที่หน้า Google ไม่มีรหัสมา แจ้งว่าไม่สำเร็จ ทั้งแบบ ? และ #', async () => {
    const { finishSignIn } = await load();
    await expect(finishSignIn(`${BACK}?error=access_denied&error_description=cancelled`)).rejects.toThrow('cancelled');
    await expect(finishSignIn(`${BACK}#error=server_error`)).rejects.toThrow('เข้าสู่ระบบไม่สำเร็จ');
    expect(exchange).not.toHaveBeenCalled();
  });

  it('เลิกฟังแล้วไม่รับลิงก์อีก', async () => {
    const { watchSignInReturn } = await load();
    const page = screen();
    const stop = watchSignInReturn(page);
    await settle();
    stop();
    comeBack(`${BACK}?code=gone`);
    await settle();
    expect(exchange).not.toHaveBeenCalled();
  });

  it('ปิดหน้าระหว่างกำลังดูลิงก์ ไม่ใช้ลิงก์นั้นต่อ', async () => {
    const { watchSignInReturn } = await load();
    const page = screen();
    const stop = watchSignInReturn(page);
    await settle();
    comeBack(`${BACK}?code=late`);
    stop();
    await settle();
    expect(page.onStart).not.toHaveBeenCalled();
    expect(exchange).not.toHaveBeenCalled();
  });
});

describe('กดเข้าสู่ระบบ', () => {
  it('กดซ้ำทั้งที่แท็บเก่ายังค้าง ใช้รอบเดิม เลือกบัญชีจากแท็บไหนก็เข้าได้', async () => {
    const { openSignIn } = await load();
    const first = await openSignIn(BACK);
    expect(await openSignIn(BACK)).toBe(first);
    expect(authorize).toHaveBeenCalledOnce();
    expect(authorize).toHaveBeenCalledWith(expect.objectContaining({ provider: 'google', options: expect.objectContaining({ redirectTo: BACK, skipBrowserRedirect: true }) }));
  });

  it('รอบก่อนจบไปแล้ว ไม่ว่าจะสำเร็จหรือไม่ เริ่มรอบใหม่', async () => {
    const { openSignIn, finishSignIn } = await load();
    const first = await openSignIn(BACK);
    exchange.mockResolvedValue({ error: new Error('bad') });
    await expect(finishSignIn(`${BACK}?code=a`)).rejects.toThrow('bad');
    expect(await openSignIn(BACK)).not.toBe(first);
  });

  it('รหัสลับของรอบก่อนถูกล้าง หรือที่อยู่แอปเปลี่ยน เริ่มรอบใหม่', async () => {
    const { openSignIn } = await load();
    const first = await openSignIn(BACK);
    store.clear();
    const second = await openSignIn(BACK);
    expect(second).not.toBe(first);
    expect(await openSignIn('classping://auth/callback')).not.toBe(second);
  });

  it('รอบเดิมทิ้งไว้นาน หน้า Google หมดอายุ เริ่มรอบใหม่', async () => {
    const { openSignIn } = await load();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const first = await openSignIn(BACK);
    now.mockReturnValue(1_000 + 119_000);
    expect(await openSignIn(BACK)).toBe(first);
    now.mockReturnValue(1_000 + 121_000);
    expect(await openSignIn(BACK)).not.toBe(first);
    now.mockRestore();
  });

  it('ขอหน้าเข้าสู่ระบบไม่ได้ ส่งต่อเหตุผล', async () => {
    const { openSignIn } = await load();
    authorize.mockResolvedValue({ data: { url: null }, error: new Error('offline') });
    await expect(openSignIn(BACK)).rejects.toThrow('offline');
  });
});

it('Google ไม่ให้ลิงก์มา บอกว่าเปิดไม่ได้ ไม่เปิดหน้าเปล่า และรอบหน้าขอใหม่', async () => {
  const { openSignIn } = await load();
  authorize.mockResolvedValueOnce({ data: { url: null }, error: null });
  await expect(openSignIn(BACK)).rejects.toThrow('เปิดหน้า Google ไม่ได้');
  expect(await openSignIn(BACK)).toContain('https://auth.test/');
});
