import { Logger } from '@nestjs/common';
import { ExpoPush, type PushMessage } from './expo-push.js';

const message = (to: string): PushMessage => ({ to, title: 'หัวข้อ', body: 'ข้อความ', ttl: 60, data: { id: 'n1', kind: 'leave', courseId: null } });
const MIN = 60_000;

function setup(...answers: (object | Response | Error)[]) {
  const clock = { now: new Date('2026-12-30T03:00:00Z') };
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(init.body as string) });
    const answer = answers.shift() ?? { data: {} };
    if (answer instanceof Error) throw answer;
    return answer instanceof Response ? answer : Response.json(answer);
  });
  const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  return { push: new ExpoPush(() => clock.now), calls, warned, later: (ms: number) => { clock.now = new Date(clock.now.getTime() + ms); } };
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('ส่งไปที่ Expo พร้อมเสียงและช่องที่แอปตั้งไว้', async () => {
  const { push, calls } = setup({ data: [{ status: 'ok', id: 't1' }] });
  expect(await push.send([message('A')])).toEqual(['ok']);
  expect(calls).toEqual([{
    url: 'https://exp.host/--/api/v2/push/send',
    body: [{ ...message('A'), sound: 'default', priority: 'high', channelId: 'default' }],
  }]);
});

it('บอกผลของแต่ละเครื่อง ข้อผิดพลาดเขียน log ไม่มีเลขเครื่องหรือข้อความ', async () => {
  const { push, warned } = setup({ data: [
    { status: 'ok', id: 't1' },
    { status: 'error', message: '"SECRET-B" is not registered', details: { error: 'DeviceNotRegistered' } },
    { status: 'error', message: 'SECRET-C too big', details: { error: 'MessageTooBig' } },
  ] });
  expect(await push.send([message('A'), message('SECRET-B'), message('SECRET-C')])).toEqual(['ok', 'gone', 'failed']);
  expect(warned).toHaveBeenCalledTimes(1);
  expect(String(warned.mock.calls[0][0])).toContain('MessageTooBig');
  expect(String(warned.mock.calls[0][0])).not.toMatch(/SECRET|ข้อความ$/);
});

it('Expo ล่ม ตอบผิดรูป หรือไม่รับทั้งชุด ให้ลองใหม่', async () => {
  const { push } = setup(new Error('offline'), new Response('bad', { status: 502 }), { errors: [{ code: 'INTERNAL' }] }, { data: [] });
  for (let n = 0; n < 4; n++) await expect(push.send([message('A')])).rejects.toThrow();
});

describe('มีเครื่องจากแอปอื่นปนมา', () => {
  // เหมือน Expo ที่ไม่รับทั้งชุดเมื่อมีเครื่องจากหลายโปรเจกต์
  function expo(down = '') {
    const got: string[] = [];
    let asked = 0;
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      asked += 1;
      const to = (JSON.parse(init.body as string) as { to: string }[]).map((m) => m.to);
      if (new Set(to.map((token) => token[0])).size > 1) return Response.json({ errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS' }] }, { status: 400 });
      if (to.includes(down)) throw new Error('offline');
      got.push(...to);
      return Response.json({ data: to.map((id) => ({ status: 'ok', id })) });
    });
    return { got, asked: () => asked };
  }
  const tokens = Array.from({ length: 100 }, (_, n) => (n === 37 ? 'x-other' : `a-${n}`));

  it('คนอื่นในชุดเดียวกันยังได้ครบ คนละครั้งเดียว', async () => {
    const { got, asked } = expo();
    expect(await new ExpoPush(() => new Date()).send(tokens.map(message))).toEqual(tokens.map(() => 'ok'));
    expect(got).toEqual(tokens);
    expect(asked()).toBeLessThan(20);
  });

  it('ระหว่างแยกชุดเน็ตหลุดไปส่วนหนึ่ง บอกแค่ส่วนนั้นว่าไม่สำเร็จ', async () => {
    const { got } = expo('a-99');
    const results = await new ExpoPush(() => new Date()).send(tokens.map(message));
    expect(tokens.filter((_, n) => results[n] === 'ok')).toEqual(got);
    expect(results[99]).toBe('failed');
    expect(got.length).toBeGreaterThan(40);
  });
});

it('Expo ไม่รับเพราะเรื่องอื่น ไม่แยกส่งทีละเครื่อง และบอกสาเหตุ', async () => {
  const { push, calls } = setup(Response.json({ errors: [{ code: 'UNAUTHORIZED' }] }, { status: 401 }));
  await expect(push.send([message('A'), message('B')])).rejects.toThrow('UNAUTHORIZED');
  expect(calls).toHaveLength(1);
});

it('ถามผลส่งหลัง 15 นาที ครั้งเดียว แล้วบอกเครื่องที่ใช้ไม่ได้แล้ว', async () => {
  const { push, calls, later, warned } = setup(
    { data: [{ status: 'ok', id: 't1' }, { status: 'ok', id: 't2' }, { status: 'ok', id: 't3' }] },
    { data: {
      t1: { status: 'ok' },
      t2: { status: 'error', details: { error: 'DeviceNotRegistered' } },
      t3: { status: 'error', message: 'no key', details: { error: 'InvalidCredentials' } },
    } },
  );
  await push.send([message('A'), message('B'), message('C')]);
  later(14 * MIN);
  expect(await push.deadTokens()).toEqual([]);
  expect(calls).toHaveLength(1);
  later(MIN);
  expect(await push.deadTokens()).toEqual(['B']);
  expect(calls[1]).toEqual({ url: 'https://exp.host/--/api/v2/push/getReceipts', body: { ids: ['t1', 't2', 't3'] } });
  expect(String(warned.mock.calls[0][0])).toContain('InvalidCredentials');
  expect(await push.deadTokens()).toEqual([]);
  expect(calls).toHaveLength(2);
});

it('ถามผลส่งไม่ได้ก็ไม่เป็นไร', async () => {
  const { push, later } = setup({ data: [{ status: 'ok', id: 't1' }] }, new Error('offline'));
  await push.send([message('A')]);
  later(20 * MIN);
  expect(await push.deadTokens()).toEqual([]);
});
