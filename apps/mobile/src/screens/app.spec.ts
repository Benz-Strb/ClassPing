import { createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, parts, phone, run, startClock, wait } from '../testing/phone';

const away = vi.hoisted(() => ({
  saved: null as unknown, change: (_event: string, _session: unknown) => {}, ended: (_message: string) => {}, returned: {} as { onStart: () => void; onEnd: (message: string | null) => void },
  forgetAll: vi.fn(), dropDevice: vi.fn(async () => {}), stopped: [] as string[], scheme: 'light', fonts: [true, null] as [boolean, Error | null], preferences: Promise.resolve() as Promise<void>,
}));
vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  return { ...await reactNative(), ActivityIndicator: part('ActivityIndicator') };
});
vi.mock('expo-font', () => ({ isLoaded: () => true, useFonts: () => away.fonts }));
vi.mock('expo-status-bar', async () => ({ StatusBar: (await import('../testing/phone')).part('StatusBar') }));
vi.mock('react-native-safe-area-context', async () => { const { part } = await import('../testing/phone'); return { SafeAreaProvider: part('SafeAreaProvider'), SafeAreaView: part('SafeAreaView') }; });
vi.mock('../lib/supabase', () => ({ supabase: { auth: { onAuthStateChange: (listener: typeof away.change) => { away.change = listener; return { data: { subscription: { unsubscribe: () => away.stopped.push('auth') } } }; } } } }));
vi.mock('../lib/session', () => ({ savedSession: async () => away.saved, onSessionEnded: (listener: typeof away.ended) => { away.ended = listener; return () => away.stopped.push('ended'); } }));
vi.mock('../lib/sign-in-return', () => ({ watchSignInReturn: (listener: typeof away.returned) => { away.returned = listener; return () => away.stopped.push('return'); } }));
vi.mock('../lib/memory', () => ({ forgetAll: away.forgetAll }));
vi.mock('../lib/push', () => ({ dropDevice: away.dropDevice }));
vi.mock('../lib/preferences', () => ({ loadPreferences: () => away.preferences, useScheme: () => away.scheme }));
vi.mock('../ui/LookChange', async () => ({ LookStage: (await import('../testing/phone')).part('LookStage') }));
vi.mock('../ui/AuthEntrance', async () => {
  const { part } = await import('../testing/phone');
  const Entrance = part('AuthEntrance');
  return { AuthEntrance: ({ children }: { children: (ready: () => void) => object }) => createElement(Entrance, {}, children(() => {}) as never) };
});
vi.mock('../ui/Opening', async () => ({ Opening: (await import('../testing/phone')).part('Opening') }));
vi.mock('./LoginScreen', async () => ({ LoginScreen: (await import('../testing/phone')).part('LoginScreen') }));
vi.mock('./MeScreen', async () => ({ MeScreen: (await import('../testing/phone')).part('MeScreen') }));

const { default: App } = await import('../../App');

const person = (id: string) => ({ user: { id } });
const open = () => mount(() => null, {}, () => createElement(App));
const login = () => parts<{ error: string | null; returning: boolean }>('LoginScreen')[0];
const entrances = () => parts('AuthEntrance').length;
const showing = () => ['Opening', 'ActivityIndicator', 'LoginScreen', 'MeScreen'].filter(name => parts(name).length);

beforeEach(() => {
  startClock();
  phone.os = 'android';
  Object.assign(away, { saved: null, stopped: [], scheme: 'light', fonts: [true, null], preferences: Promise.resolve() });
  away.forgetAll.mockClear();
  away.dropDevice.mockClear();
});

it('ยังไม่เคยเข้าสู่ระบบเห็นหน้าเข้าสู่ระบบ เคยเข้าแล้วเข้าแอปเลย', async () => {
  const first = await open();
  expect(showing()).toEqual(['LoginScreen']);
  expect(login()).toMatchObject({ error: null, returning: false });
  await first.unmount();
  away.saved = person('a');
  await open();
  expect(showing()).toContain('MeScreen');
  expect(showing()).not.toContain('LoginScreen');
});

it('เปิดแอปตอนเข้าสู่ระบบไว้แล้ว พื้นเปล่าครู่เดียวแล้วเข้าหน้าแอปเลย ไม่มีอะไรบังระหว่างรอข้อมูล', async () => {
  let ready = () => {};
  away.preferences = new Promise(done => { ready = done; });
  away.saved = person('a');
  const screen = await open();
  expect(showing()).toEqual(['Opening']);
  ready();
  await screen.update({});
  expect(showing()).toEqual(['MeScreen']);
  expect(entrances()).toBe(0);
});

it('โหมดมืด ตัวหนังสือแถบบนเป็นสีเข้มตอนพื้นยังสว่าง เข้าแอปแล้วเป็นสีอ่อน', async () => {
  let ready = () => {};
  away.preferences = new Promise(done => { ready = done; });
  away.scheme = 'dark';
  away.saved = person('a');
  const screen = await open();
  const bar = () => parts<{ style: string }>('StatusBar').map(item => item.style);
  expect(bar()).toEqual(['dark']);
  ready();
  await screen.update({});
  expect(bar()).toEqual(['light']);
});

it('ท่าเข้าแอปจากหน้าเข้าสู่ระบบ เล่นเฉพาะตอนเพิ่งเข้าสู่ระบบ', async () => {
  away.saved = person('a');
  await open();
  // ระบบล็อกอินบอกว่าเข้าแล้วทุกครั้งที่เปิดแอป ทั้งที่ผู้ใช้ไม่ได้กดอะไร
  run(() => away.change('SIGNED_IN', person('a')));
  expect(entrances()).toBe(0);
  run(() => away.change('SIGNED_OUT', null));
  run(() => away.change('SIGNED_IN', person('a')));
  expect(entrances()).toBe(1);
});

it('รอฟอนต์และการตั้งค่าภาษาก่อนขึ้นหน้าจอ ฟอนต์โหลดไม่ได้ก็ยังใช้แอปได้', async () => {
  let ready = () => {};
  away.preferences = new Promise(done => { ready = done; });
  const screen = await open();
  expect(showing()).toEqual(['Opening']);
  away.fonts = [false, null];
  ready();
  await screen.update({});
  expect(showing()).toEqual(['Opening']);
  away.fonts = [false, new Error('โหลดไม่ได้')];
  await screen.update({});
  expect(showing()).toEqual(['LoginScreen']);
});

it('ไม่มีเน็ตตอนเปิดแอป ระบบล็อกอินบอกว่าไม่มีใครอยู่ แต่ยังใช้ที่จำไว้ต่อ', async () => {
  away.saved = person('a');
  await open();
  run(() => away.change('INITIAL_SESSION', null));
  expect(showing()).toContain('MeScreen');
  expect(showing()).not.toContain('LoginScreen');
  expect(away.forgetAll).not.toHaveBeenCalled();
});

it('เปลี่ยนคนใช้หรือออกจากระบบล้างข้อมูลของคนก่อน ต่ออายุของคนเดิมไม่ล้าง', async () => {
  away.saved = person('a');
  await open();
  run(() => away.change('TOKEN_REFRESHED', person('a')));
  expect(away.forgetAll).not.toHaveBeenCalled();
  run(() => away.change('SIGNED_IN', person('b')));
  expect(away.forgetAll).toHaveBeenCalledTimes(1);
  run(() => away.change('TOKEN_REFRESHED', person('b')));
  expect(away.forgetAll).toHaveBeenCalledTimes(1);
  run(() => away.change('SIGNED_OUT', null));
  expect(away.forgetAll).toHaveBeenCalledTimes(2);
  expect(showing()).toEqual(['LoginScreen']);
});

it('หมดเวลาใช้งาน กลับหน้าเข้าสู่ระบบพร้อมเหตุผล เข้าใหม่แล้วเหตุผลเดิมไม่ค้าง', async () => {
  away.saved = person('a');
  await open();
  run(() => away.ended('หมดเวลาใช้งาน'));
  expect(away.forgetAll).toHaveBeenCalledTimes(1);
  expect(login().error).toBe('หมดเวลาใช้งาน');
  run(() => away.change('SIGNED_IN', person('a')));
  expect(showing()).toEqual(['MeScreen']);
  run(() => away.change('SIGNED_OUT', null));
  expect(login().error).toBeNull();
});

it('กลับจากหน้า Google ขึ้นว่ากำลังเข้า ไม่สำเร็จบอกเหตุผล ลองใหม่แล้วเหตุผลหาย', async () => {
  await open();
  run(() => away.returned.onStart());
  expect(login()).toMatchObject({ error: null, returning: true });
  run(() => away.returned.onEnd('เข้าสู่ระบบไม่สำเร็จ'));
  expect(login()).toMatchObject({ error: 'เข้าสู่ระบบไม่สำเร็จ', returning: false });
  run(() => away.returned.onStart());
  expect(login()).toMatchObject({ error: null, returning: true });
});

it('ปิดแอปแล้วเลิกฟังทุกอย่าง และบนเว็บไม่อ่านรหัสซ้ำกับ supabase', async () => {
  const screen = await open();
  await screen.unmount();
  expect(away.stopped.sort()).toEqual(['auth', 'ended', 'return']);
  phone.os = 'web';
  away.stopped = [];
  const web = await open();
  await web.unmount();
  expect(away.stopped.sort()).toEqual(['auth', 'ended']);
});

it('ไม่มีใครเข้าสู่ระบบแล้ว เครื่องเลิกรับแจ้งเตือนของคนเดิม ระหว่างใช้งานไม่ยุ่ง', async () => {
  away.saved = person('a');
  await open();
  run(() => away.change('TOKEN_REFRESHED', person('a')));
  expect(away.dropDevice).not.toHaveBeenCalled();
  run(() => away.ended('หมดเวลาใช้งาน'));
  expect(away.dropDevice).toHaveBeenCalledTimes(1);
  run(() => away.change('SIGNED_IN', person('b')));
  run(() => away.change('SIGNED_OUT', null));
  expect(away.dropDevice).toHaveBeenCalledTimes(2);
});

it('ออกจากระบบตอนไม่มีเน็ต ลองเลิกรับแจ้งเตือนซ้ำเองระหว่างค้างอยู่หน้าเข้าสู่ระบบ เข้าใหม่แล้วหยุด', async () => {
  away.saved = person('a');
  await open();
  run(() => away.change('SIGNED_OUT', null));
  await wait(65_000);
  expect(away.dropDevice).toHaveBeenCalledTimes(3);
  run(() => away.change('SIGNED_IN', person('b')));
  await wait(65_000);
  expect(away.dropDevice).toHaveBeenCalledTimes(3);
});
