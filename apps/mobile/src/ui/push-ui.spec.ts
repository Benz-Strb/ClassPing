import { createElement, type ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, parts, run, startClock, wait } from '../testing/phone';

const asked = vi.hoisted(() => ({ system: 0, kept: new Map<string, string>(), broken: false }));
vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  return { ...await reactNative(), View: part('View') };
});
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (key: string) => { if (asked.broken) throw new Error('อ่านไม่ได้'); return asked.kept.get(key) ?? null; },
  setItem: async (key: string, value: string) => { asked.kept.set(key, value); },
} }));
vi.mock('./primitives', async () => { const { part } = await import('../testing/phone'); return { Pressable: part('Pressable'), Text: part('Text') }; });
vi.mock('./AppIcon', async () => ({ AppIcon: (await import('../testing/phone')).part('AppIcon') }));
vi.mock('./theme', () => ({ themed: () => () => ({}), useTheme: () => ({ colors: {} }) }));
vi.mock('../lib/preferences', () => ({ useT: () => (text: string) => text }));
const { PushCard } = await import('./PushCard');

type State = 'none' | 'ask' | 'on' | 'blocked';
const push = (state: State) => ({ state, ask: async () => { asked.system += 1; } });
const texts = () => parts<{ children: ReactNode }>('Text').map(one => one.children);
const press = async (label: string) => {
  const has = (node: ReactNode): boolean => Array.isArray(node) ? node.some(has) : node === label || (!!node && typeof node === 'object' && 'props' in node && has((node.props as { children?: ReactNode }).children));
  const button = parts<{ children: ReactNode; onPress: () => void }>('Pressable').find(one => has(one.children))!;
  run(() => { button.onPress(); });
  await wait(20);
};
const card = async (state: State) => {
  const page = await mount(() => null, state, () => createElement(PushCard, { push: push(state) }));
  await wait(20);
  return page;
};
beforeEach(() => { startClock(); Object.assign(asked, { system: 0, broken: false }); asked.kept.clear(); });

it('ยังไม่เคยตอบ ขึ้นการ์ดถามก่อน กดเปิดแล้วเครื่องถึงจะถาม', async () => {
  await card('ask');
  expect(texts()).toContain('เปิดแจ้งเตือน');
  expect(asked.system).toBe(0);
  await press('เปิดแจ้งเตือน');
  expect(asked.system).toBe(1);
});

it('กดไว้ทีหลังแล้วการ์ดหายไปเลย เปิดแอปใหม่ก็ไม่ถามซ้ำ', async () => {
  const page = await card('ask');
  await press('ไว้ทีหลัง');
  expect(texts()).toEqual([]);
  await page.unmount();
  await card('ask');
  expect(texts()).toEqual([]);
  expect(asked.system).toBe(0);
});

it.each(['none', 'on', 'blocked'] as const)('สิทธิ์เป็น %s ไม่ขึ้นการ์ด', async (state) => {
  await card(state);
  expect(texts()).toEqual([]);
});

it('อ่านค่าที่จำไว้ไม่ได้ ไม่ขึ้นการ์ด หน้าแรกยังใช้ได้', async () => {
  asked.broken = true;
  await card('ask');
  expect(texts()).toEqual([]);
});
