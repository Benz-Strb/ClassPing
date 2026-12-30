import { Logger } from '@nestjs/common';
import type { AppConfig } from '../config/config.js';
import { LeaveOcrClient } from './leave-ocr.client.js';

const config = { leaveOcrServiceUrl: 'http://ocr.test', leaveOcrServiceToken: 'o'.repeat(32) } as AppConfig;
const client = () => new LeaveOcrClient(config);
const read = () => client().readLeaveDocument(Buffer.from('image'), 'image/png');
afterEach(() => vi.unstubAllGlobals());

it('uses only the independent OCR endpoint/token and multipart evidence', async () => {
  const fetch = vi.fn(async () => Response.json({ data: { lines: [{ text: 'พัก 2 วัน', score: null }] } }));
  vi.stubGlobal('fetch', fetch);
  await expect(read()).resolves.toEqual({ lines: [{ text: 'พัก 2 วัน', score: null }] });
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe('http://ocr.test/leave/ocr');
  expect(new Headers(init.headers).get('X-OCR-Token')).toBe(config.leaveOcrServiceToken);
  expect(new Headers(init.headers).has('X-Face-Token')).toBe(false);
  expect((init.body as FormData).get('image')).toBeInstanceOf(Blob);
});

it.each([401, 429, 500, 503])('returns an OCR-specific error for provider status %i', async status => {
  vi.stubGlobal('fetch', async () => Response.json({ error: { message: 'private provider detail' } }, { status }));
  await expect(read()).rejects.toMatchObject({ code: 'LEAVE_OCR_UNAVAILABLE' });
});

it('รูปที่ถ่ายไกลบอกมาพร้อมข้อความ ค่าอื่นไม่ถือว่าไกล', async () => {
  const reply = (far: unknown) => vi.stubGlobal('fetch', async () => Response.json({ data: { lines: [{ text: 'พัก 2 วัน', score: null }], far } }));
  reply(true);
  await expect(read()).resolves.toMatchObject({ far: true });
  for (const other of [false, 'true', 1, null, undefined]) {
    reply(other);
    await expect(read()).resolves.not.toHaveProperty('far');
  }
});

it('handles a stopped worker without mentioning face scanning', async () => {
  vi.stubGlobal('fetch', async () => { throw new TypeError('connection refused'); });
  await expect(read()).rejects.toMatchObject({ code: 'LEAVE_OCR_UNAVAILABLE' });
});

it.each([
  '{}', '{"data":{"lines":"ข้อความ"}}', '{"data":{"lines":[null]}}', '{"data":{"lines":[{"text":"ก"}]}}',
  '{"data":{"lines":[{"text":"ก","score":"0.9"}]}}', '{"data":{"lines":[{"text":"ก","score":1e999}]}}',
  '{"data":{"lines":[{"text":"ก","score":0.9},{"text":5,"score":0.9}]}}', 'ไม่ใช่ JSON',
])('คำตอบที่รูปแบบไม่ถูกต้องไม่เอามาใช้: %s', async (reply) => {
  vi.stubGlobal('fetch', async () => new Response(reply));
  await expect(read()).rejects.toMatchObject({ status: 503, code: 'LEAVE_OCR_UNAVAILABLE' });
});

it('log แยกให้เห็นว่าอ่านนานเกินหรือต่อไม่ได้', async () => {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  for (const [error, message] of [
    [new DOMException('x', 'TimeoutError'), 'อ่าน /leave/ocr ไม่เสร็จใน 110 วินาที'],
    [new TypeError('fetch failed'), 'ต่อ Typhoon ไม่ได้ (/leave/ocr)'],
  ] as const) {
    vi.stubGlobal('fetch', async () => { throw error; });
    await expect(read()).rejects.toMatchObject({ code: 'LEAVE_OCR_UNAVAILABLE' });
    expect(warn).toHaveBeenLastCalledWith(expect.stringContaining(message));
  }
  warn.mockRestore();
});

it('rejects malformed success payloads', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ data: { lines: [{ text: 123 }] } }));
  await expect(read()).rejects.toMatchObject({ code: 'LEAVE_OCR_UNAVAILABLE' });
});

it('preserves recoverable document validation errors', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ error: { message: 'PDF ต้องมี 1–10 หน้า' } }, { status: 400 }));
  await expect(read()).rejects.toMatchObject({ code: 'INVALID_EVIDENCE', message: 'PDF ต้องมี 1–10 หน้า' });
});

it('requires OCR configuration without falling back to the face service', async () => {
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
  await expect(new LeaveOcrClient({} as AppConfig).readLeaveDocument(Buffer.from('x'), 'image/png')).rejects.toMatchObject({ code: 'LEAVE_OCR_UNAVAILABLE' });
  expect(fetch).not.toHaveBeenCalled();
});

it('routes timetable documents to the timetable OCR endpoint', async () => {
  const fetch = vi.fn(async () => Response.json({ data: { lines: [{ text: 'CE360 จันทร์ 09:00-12:00', score: null }] } }));
  vi.stubGlobal('fetch', fetch);
  await expect(client().readTimetableDocument(Buffer.from('image'), 'image/png')).resolves.toMatchObject({ lines: [{ text: 'CE360 จันทร์ 09:00-12:00' }] });
  const [url] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe('http://ocr.test/schedules/ocr');
});

it('returns a timetable-specific error when OCR is unavailable', async () => {
  vi.stubGlobal('fetch', async () => { throw new Error('private provider detail'); });
  await expect(client().readTimetableDocument(Buffer.from('image'), 'image/png')).rejects.toMatchObject({ code: 'TIMETABLE_OCR_UNAVAILABLE' });
});

it('reads student cards with the same local OCR reader', async () => {
  const fetch = vi.fn(async () => Response.json({ data: { lines: [{ text: '66112106', score: null }] } }));
  vi.stubGlobal('fetch', fetch);
  await expect(client().readCard(Buffer.from('image'), 'image/png')).resolves.toEqual({ lines: [{ text: '66112106', score: null }] });
  const [url] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe('http://ocr.test/leave/ocr?kind=card');
});

it('returns a card-specific error when OCR is unavailable', async () => {
  vi.stubGlobal('fetch', async () => { throw new Error('private provider detail'); });
  await expect(client().readCard(Buffer.from('image'), 'image/png')).rejects.toMatchObject({ code: 'CARD_OCR_UNAVAILABLE' });
});
