import { createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, part, parts, phone, startClock, watchDrawn } from '../testing/phone';

vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  return { ...await reactNative(), View: part('View') };
});
const screen = vi.hoisted(() => (...names: string[]) => async () => {
  const { part } = await import('../testing/phone');
  return Object.fromEntries(names.map(name => [name, part(name)]));
});
vi.mock('./TopBlur', screen('Behind', 'TopBlur'));
vi.mock('./primitives', screen('Pressable', 'Text'));
vi.mock('./AppIcon', screen('AppIcon'));
vi.mock('./Band', screen('Band'));
vi.mock('./screen', () => ({ useInsets: () => phone.insets }));
vi.mock('./theme', () => ({ pageGutter: () => 18, themed: () => () => ({}), useTheme: () => ({ colors: {} }) }));
vi.mock('../lib/preferences', () => ({ useT: () => (text: string) => text }));
const { BarsProvider } = await import('./Bars');
const { StackedPage } = await import('./StackedPage');

beforeEach(() => { startClock(); });

it('กดเปิดแล้วหัวกับพื้นของหน้าขึ้นก่อน เนื้อหาที่วาดนานตามมาทีหลัง หน้าจึงเริ่มเลื่อนทันที', async () => {
  const seen: string[] = [];
  const Body = part('เนื้อหา');
  watchDrawn(name => { if (['TopBlur', 'Band', 'เนื้อหา'].includes(name)) seen.push(name); });
  await mount(() => null, {}, () => createElement(BarsProvider, { top: 24, bottom: 60, motion: {} as never, toTop: 0, children: createElement(StackedPage, { title: 'วิชา', onBack: () => {}, children: createElement(Body) }) }));
  watchDrawn(null);
  // รอบแรกไม่มีเนื้อหา แต่สีหัวหน้าต้องมีแล้ว ไม่งั้นแถบบนจะซีดวูบ
  expect(seen.slice(0, 2)).toEqual(['Band', 'TopBlur']);
  expect(seen).toContain('เนื้อหา');
  expect([parts('เนื้อหา').length, parts('Band').length]).toEqual([1, 0]);
});
