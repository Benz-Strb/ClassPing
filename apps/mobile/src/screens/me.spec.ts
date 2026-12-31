import { createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, parts, startClock, wait } from '../testing/phone';

const done = vi.hoisted(() => [] as string[]);
const server = vi.hoisted(() => ({ answer: Promise.resolve() as Promise<void> }));
vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  return { ...await reactNative(), ActivityIndicator: part('ActivityIndicator') };
});
const screen = vi.hoisted(() => (...names: string[]) => async () => {
  const { part } = await import('../testing/phone');
  return Object.fromEntries(names.map(name => [name, part(name)]));
});
vi.mock('react-native-safe-area-context', screen('SafeAreaView'));
vi.mock('../ui/primitives', screen('Pressable', 'Text'));
vi.mock('../ui/theme', () => ({ themed: () => () => ({}), useTheme: () => ({ colors: {} }) }));
vi.mock('../lib/preferences', () => ({ useT: () => (text: string) => text }));
vi.mock('./ConsentScreen', screen('ConsentScreen'));
vi.mock('./EnrollScreen', screen('EnrollScreen'));
vi.mock('./IdentityScreen', screen('IdentityScreen'));
vi.mock('./WebOnlyScreen', screen('WebOnlyScreen'));
vi.mock('./StudentNavigator', screen('HomeOutline', 'StudentNavigator'));
vi.mock('../lib/face', () => ({ discardCached: () => {} }));
vi.mock('../lib/api', () => ({ ApiError: class extends Error {}, apiGet: async () => ({}), apiFetch: async (path: string) => { await server.answer; return path === '/me' ? { role: 'student', studentId: '1', pdpaConsentAt: '2026-01-01' } : { complete: true, verified: true, done: [] }; } }));
vi.mock('../lib/push', () => ({ leaveDevice: async () => { done.push('บอกเซิร์ฟเวอร์'); } }));
vi.mock('../lib/session', () => ({ endSession: async () => { done.push('ออก'); } }));
const { MeScreen } = await import('./MeScreen');

beforeEach(() => { startClock(); done.length = 0; server.answer = Promise.resolve(); });

it('ออกจากระบบแล้วบอกเซิร์ฟเวอร์ให้เลิกส่งมาเครื่องนี้ก่อน ออกแล้วจะบอกไม่ได้', async () => {
  await mount(() => null, {}, () => createElement(MeScreen, {}));
  await wait(20);
  await parts<{ onSignOut: () => Promise<void> }>('StudentNavigator')[0].onSignOut();
  expect(done).toEqual(['บอกเซิร์ฟเวอร์', 'ออก']);
});

it('ระหว่างรอข้อมูลบัญชีขึ้นโครงหน้าตารางเรียน ไม่ใช่วงหมุน ข้อมูลมาแล้วเป็นหน้าจริง', async () => {
  let arrive = () => {};
  server.answer = new Promise(done => { arrive = done; });
  await mount(() => null, {}, () => createElement(MeScreen, {}));
  await wait(20);
  const showing = () => ['HomeOutline', 'ActivityIndicator', 'StudentNavigator'].filter(name => parts(name).length);
  expect(showing()).toEqual(['HomeOutline']);
  arrive();
  await wait(20);
  expect(showing()).toEqual(['StudentNavigator']);
});

it('โหลดบัญชีไม่ได้ โครงหน้าหายไป ขึ้นปุ่มลองใหม่แทน', async () => {
  server.answer = Promise.reject(new Error('ไม่มีเน็ต'));
  server.answer.catch(() => {});
  await mount(() => null, {}, () => createElement(MeScreen, {}));
  await wait(20);
  expect(parts('HomeOutline')).toHaveLength(0);
  expect(parts('Pressable')).toHaveLength(2);
});
