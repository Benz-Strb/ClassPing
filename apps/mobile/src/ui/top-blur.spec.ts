import { createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, parts, phone, run, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => {
  const { part, phone, reactNative } = await import('../testing/phone');
  const real = await reactNative();
  return { ...real, View: part('View'), Platform: { get OS() { return phone.os; }, Version: 33, select: real.Platform.select } };
});
vi.mock('@react-native-masked-view/masked-view', async () => ({ default: (await import('../testing/phone')).part('Masked') }));
vi.mock('expo-blur', async () => { const { part } = await import('../testing/phone'); return { BlurView: part('BlurView'), BlurTargetView: part('BlurTargetView') }; });
vi.mock('../lib/preferences', () => ({ useScheme: () => 'light' }));
vi.mock('./theme', () => ({ useTheme: () => ({ workspace: { band: '#CFE2F3' } }) }));
const { createUnder } = await import('./under');
type Blur = typeof import('./TopBlur');
const load = async (os: 'android' | 'ios'): Promise<Blur> => {
  phone.os = os;
  // @ts-expect-error ?ios ทำให้ได้ไฟล์เดิมอีกชุด
  return os === 'ios' ? import('./TopBlur.tsx?ios') : import('./TopBlur');
};

async function openStrip(os: 'android' | 'ios' = 'android') {
  const { TopBlur } = await load(os);
  const under = createUnder();
  await mount(() => null, {}, () => createElement(TopBlur, { height: 40, behind: { current: null }, under }));
  const hidden = () => Object.assign({}, ...[parts('Masked')[0].style].flat(9).filter(Boolean)).display === 'none';
  return { under, hidden, blurs: () => parts('BlurView').length };
}

beforeEach(() => { startClock(); });

it('Android เบลอเฉพาะตอนมีเนื้อหาอยู่ใต้หัว อยู่บนสุดไม่วาดเบลอให้เปลืองแรง', async () => {
  const strip = await openStrip();
  // เตรียมไว้แล้วแต่ยังไม่วาด เริ่มเลื่อนจะได้ไม่สะดุด
  expect([strip.blurs(), strip.hidden()]).toEqual([1, true]);
  run(() => strip.under.mark(true));
  expect(strip.hidden()).toBe(false);
});

it('กลับขึ้นบนสุดหรือเปลี่ยนไปหน้าที่อยู่บนสุด รอหน้าเปลี่ยนเสร็จก่อนค่อยเลิกเบลอ แถบบนจะได้ไม่กระพริบ', async () => {
  const strip = await openStrip();
  run(() => strip.under.mark(true));
  run(() => strip.under.mark(false));
  await wait(240);
  expect(strip.hidden()).toBe(false);
  await wait(200);
  expect(strip.hidden()).toBe(true);
  // เลื่อนลงอีกก่อนครบเวลา ไม่เลิกเบลอ
  run(() => strip.under.mark(true));
  run(() => strip.under.mark(false));
  await wait(100);
  run(() => strip.under.mark(true));
  await wait(1000);
  expect(strip.hidden()).toBe(false);
});

it('iPhone เบลอไว้ตลอดเหมือนเดิม', async () => {
  const strip = await openStrip('ios');
  expect(strip.hidden()).toBe(false);
});
