import { createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, parts, startClock, wait } from '../testing/phone';

const done = vi.hoisted(() => [] as string[]);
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
vi.mock('./StudentNavigator', screen('StudentNavigator'));
vi.mock('../lib/face', () => ({ discardCached: () => {} }));
vi.mock('../lib/api', () => ({ ApiError: class extends Error {}, apiGet: async () => ({}), apiFetch: async (path: string) => path === '/me' ? { role: 'student', studentId: '1', pdpaConsentAt: '2026-01-01' } : { complete: true, verified: true, done: [] } }));
vi.mock('../lib/push', () => ({ leaveDevice: async () => { done.push('บอกเซิร์ฟเวอร์'); } }));
vi.mock('../lib/session', () => ({ endSession: async () => { done.push('ออก'); } }));
const { MeScreen } = await import('./MeScreen');

beforeEach(() => { startClock(); done.length = 0; });

it('ออกจากระบบแล้วบอกเซิร์ฟเวอร์ให้เลิกส่งมาเครื่องนี้ก่อน ออกแล้วจะบอกไม่ได้', async () => {
  await mount(() => null, {}, () => createElement(MeScreen, {}));
  await wait(20);
  await parts<{ onSignOut: () => Promise<void> }>('StudentNavigator')[0].onSignOut();
  expect(done).toEqual(['บอกเซิร์ฟเวอร์', 'ออก']);
});
