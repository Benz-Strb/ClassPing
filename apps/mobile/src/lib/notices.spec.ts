import { beforeEach, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => vi.fn<(path: string, init?: RequestInit) => Promise<unknown>>());
vi.mock('./api', async () => {
  const { reuse } = await import('./memory');
  return { apiQuiet: server, apiGet: (path: string, freshMs = 30_000) => reuse(path, freshMs, () => server(path)) };
});
import { forgetAll, recall, watch } from './memory';
import { byDay, checkUnread, loadNotices, loadTopics, markSeen, placeOf, readTap, saveTopics, UNREAD, type Notice } from './notices';

const notice = (id: string, at: string, more: Partial<Notice> = {}): Notice => ({ id, kind: 'checkin', courseId: 'c1', title: 'เช็กชื่อแล้ว', body: 'CE360', at, seen: false, ...more });
const sent = () => server.mock.calls.filter(([, init]) => init).map(([path, init]) => [init!.method, path, JSON.parse(init!.body as string)]);

beforeEach(() => { forgetAll(); server.mockReset(); });

it('กดแต่ละเรื่องแล้วไปหน้าที่ดูเรื่องนั้นได้ วิชาถูกลบไปแล้วกลับหน้าแรก', () => {
  expect([
    placeOf({ kind: 'checkin', courseId: 'c1' }), placeOf({ kind: 'exam', courseId: 'c1' }), placeOf({ kind: 'exam_tomorrow', courseId: 'c1' }),
    placeOf({ kind: 'leave', courseId: 'c1' }), placeOf({ kind: 'class', courseId: 'c1' }), placeOf({ kind: 'exam', courseId: null }),
  ]).toEqual([{ id: 'c1' }, { id: 'c1' }, { id: 'c1' }, 'leave', 'home', 'home']);
});

it.each([
  [{ id: '1', kind: 'leave', courseId: null }, { kind: 'leave', courseId: null }],
  [{ id: '1', kind: 'exam', courseId: 'c1' }, { kind: 'exam', courseId: 'c1' }],
  [{ kind: 'checkin' }, { kind: 'checkin', courseId: null }],
  [{ kind: 'เรื่องที่แอปรุ่นนี้ไม่รู้จัก', courseId: 'c1' }, null],
  [{ kind: 'exam', courseId: 7 }, { kind: 'exam', courseId: null }],
  [undefined, null], [null, null], ['x', null],
])('ข้อความที่กดมา %j', (data, expected) => expect(readTap(data)).toEqual(expected));

it('แยกตามวันของไทย ใหม่สุดอยู่บน', () => {
  const now = Date.parse('2026-12-24T00:30:00+07:00');
  const days = byDay([
    notice('a', '2026-12-23T17:10:00Z'), notice('b', '2026-12-23T16:59:00Z'), notice('c', '2026-12-23T01:00:00Z'), notice('d', '2026-12-20T05:00:00Z'),
  ], now);
  expect(days.map(({ title, items }) => [title, items.map(({ id }) => id)])).toEqual([['วันนี้', ['a']], ['เมื่อวาน', ['b', 'c']], ['อา. 20 ธ.ค.', ['d']]]);
  expect(byDay([], now)).toEqual([]);
});

it('เปิดรายการแล้วบอกว่าเห็นถึงเรื่องไหน จุดที่กระดิ่งหายตามที่เซิร์ฟเวอร์บอก', async () => {
  const list = [notice('b', '2026-12-24T03:00:00Z'), notice('a', '2026-12-24T01:00:00Z', { seen: true })];
  const dots: boolean[] = [];
  const stop = watch<{ unread: boolean }>(UNREAD, ({ unread }) => dots.push(unread));
  server.mockImplementation(async path => path === UNREAD ? { unread: sent().length === 0 } : path.startsWith('/me/notices?') ? list : { ok: true });
  await checkUnread();
  expect(await loadNotices('en')).toEqual(list);
  await markSeen(list, 'en');
  expect(sent()).toEqual([['POST', '/me/notices/seen', { until: '2026-12-24T03:00:00Z' }]]);
  expect(dots).toEqual([true, false]);
  // เปิดซ้ำ ของที่เห็นแล้วไม่ขึ้นว่าใหม่อีก แต่ยังถามเซิร์ฟเวอร์เผื่อมีเรื่องเพิ่ม
  expect(recall<Notice[]>('/me/notices?lang=en')!.map(({ seen }) => seen)).toEqual([true, true]);
  const asked = server.mock.calls.length;
  await loadNotices('en');
  expect(server.mock.calls.length).toBe(asked + 1);
  stop();
});

it('ไม่มีเรื่องใหม่ไม่ต้องบอกเซิร์ฟเวอร์ บอกไม่สำเร็จจุดยังอยู่', async () => {
  await markSeen([], 'th');
  await markSeen([notice('a', '2026-12-24T01:00:00Z', { seen: true })], 'th');
  expect(server).not.toHaveBeenCalled();
  server.mockRejectedValue(new Error('offline'));
  await markSeen([notice('a', '2026-12-24T01:00:00Z')], 'th');
  expect(recall(UNREAD)).toBeUndefined();
  await expect(checkUnread()).resolves.toBeUndefined();
});

it('เปิดปิดเรื่องแล้วเซิร์ฟเวอร์ได้ค่าล่าสุด กลับมาหน้าเดิมเห็นค่าที่ตั้งไว้', async () => {
  server.mockImplementation(async (_path, init) => init ? JSON.parse(init.body as string) : { off: [] });
  expect(await loadTopics()).toEqual([]);
  await Promise.all([saveTopics(['exam']), saveTopics(['exam', 'class']), saveTopics(['class'])]);
  expect(sent()).toEqual([['PUT', '/me/notices/settings', { off: ['exam'] }], ['PUT', '/me/notices/settings', { off: ['exam', 'class'] }], ['PUT', '/me/notices/settings', { off: ['class'] }]]);
  expect(await loadTopics()).toEqual(['class']);
});

it('กดสวิตช์รัวๆ ส่งทีละครั้งตามลำดับ ครั้งก่อนไม่สำเร็จครั้งต่อไปยังส่ง', async () => {
  const waiting: { off: string[]; finish: (ok: boolean) => void }[] = [];
  server.mockImplementation((_path, init) => new Promise((resolve, reject) => {
    const body = JSON.parse(init!.body as string) as { off: string[] };
    waiting.push({ off: body.off, finish: ok => ok ? resolve(body) : reject(new Error('offline')) });
  }));
  const first = saveTopics(['exam']);
  const second = saveTopics([]);
  await vi.waitFor(() => expect(waiting).toHaveLength(1));
  waiting[0].finish(false);
  await expect(first).rejects.toThrow('offline');
  await vi.waitFor(() => expect(waiting.map(({ off }) => off)).toEqual([['exam'], []]));
  waiting[1].finish(true);
  await second;
  expect(recall('/me/notices/settings')).toEqual({ off: [] });
});
