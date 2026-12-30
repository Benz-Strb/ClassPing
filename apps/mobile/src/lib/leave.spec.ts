import { afterEach, expect, it, vi } from 'vitest';
import { discardCached } from './face';
import { coversSessions, EMPTY_DOCUMENT_DETAILS, filterLeaves, NO_LEAVE_FILTER, normalizeDocumentDates, outsideLeave, fillDetails, readableDetails, setDocumentDate, previewLeave, sentOn, submitLeave } from './leave';
import type { LeaveRequest } from './types';

const remove = vi.hoisted(() => vi.fn());
vi.mock('expo-file-system', () => ({
  File: class extends File {
    exists = true;

    constructor(uri: string) {
      super(['test evidence'], uri.split('/').at(-1) ?? '', { type: 'application/pdf' });
    }

    delete() {
      remove(this.name);
    }
  },
  Paths: { cache: { uri: 'file:///cache/' } },
}));
vi.mock('expo-constants', () => ({
  default: { expoConfig: { hostUri: 'localhost:8081' } },
}));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: {} }));
vi.mock('./session', () => ({ endSession: vi.fn() }));
vi.mock('./supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'student-test-token' } } }) } },
}));

const evidenceUri = 'file:///cache/หลักฐาน.pdf';
const details = {
  facility: 'โรงพยาบาลทดสอบ',
  documentDate: '2026-10-29',
  leaveStartDate: '2026-10-29',
  leaveEndDate: '2026-10-30',
};

function stubApi(status: number, body: object) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
    new Response(JSON.stringify(body), { status }),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('reads evidence as a draft without submitting a leave request', async () => {
  const draft = { text: 'ใบรับรองแพทย์', reason: 'ลาป่วย', documentDetails: details, missingFields: [] };
  const fetch = stubApi(201, { data: draft });

  await expect(previewLeave('session-one', evidenceUri)).resolves.toEqual(draft);

  expect(fetch).toHaveBeenCalledOnce();
  const [url, request] = fetch.mock.calls[0];
  expect(url).toBe('http://localhost:8081/api/leave-requests/preview');
  expect(request?.method).toBe('POST');
  expect(new Headers(request?.headers).get('Authorization')).toBe('Bearer student-test-token');
  expect(new Headers(request?.headers).has('Content-Type')).toBe(false);
  const form = request?.body as FormData;
  expect(form.get('sessionId')).toBe('session-one');
  expect(form.get('evidence')).toMatchObject({ name: 'หลักฐาน.pdf', type: 'application/pdf' });
  expect(form.has('reason')).toBe(false);
});

it.each([
  { sessions: ['session-one'], field: 'sessionId', otherField: 'sessionIds', value: 'session-one' },
  { sessions: ['session-one', 'session-two'], field: 'sessionIds', otherField: 'sessionId', value: '["session-one","session-two"]' },
])('submits a leave request with $field and the edited draft', async ({ sessions, field, otherField, value }) => {
  const pending = { id: 'leave-one', status: 'pending', ocrStatus: 'pending' };
  const fetch = stubApi(201, { data: pending });

  await expect(submitLeave(sessions, 'ลาป่วย', { uri: evidenceUri, fileName: 'ใบรับรอง แพทย์.pdf' }, details)).resolves.toEqual(pending);

  expect(fetch).toHaveBeenCalledOnce();
  const [url, request] = fetch.mock.calls[0];
  expect(url).toBe('http://localhost:8081/api/leave-requests');
  expect(request?.method).toBe('POST');
  const form = request?.body as FormData;
  expect(form.get(field)).toBe(value);
  expect(form.has(otherField)).toBe(false);
  expect(form.get('reason')).toBe('ลาป่วย');
  expect(form.get('documentDetails')).toBe(JSON.stringify(details));
  expect(form.get('fileName')).toBe('ใบรับรอง แพทย์.pdf');
  expect(form.get('evidence')).toMatchObject({ name: 'หลักฐาน.pdf', type: 'application/pdf' });
});

it.each([
  [400, 'UNSUPPORTED_EVIDENCE'],
  [409, 'LEAVE_REQUEST_DUPLICATE'],
  [413, 'EVIDENCE_TOO_LARGE'],
  [429, 'RATE_LIMITED'],
])('keeps a failed submission available to retry (%i %s)', async (status, code) => {
  const fetch = stubApi(status, { error: { code, message: 'ส่งคำขอลาไม่สำเร็จ' } });

  await expect(submitLeave(['session-one'], 'ลาป่วย', { uri: evidenceUri, fileName: 'หลักฐาน.pdf' })).rejects.toMatchObject({
    status, code, message: 'ส่งคำขอลาไม่สำเร็จ',
  });
  expect(fetch).toHaveBeenCalledOnce();
  expect(remove).not.toHaveBeenCalled();
});

it('deletes cached copies while leaving the source file alone', () => {
  discardCached(null);
  discardCached('file:///documents/หลักฐาน.pdf');
  expect(remove).not.toHaveBeenCalled();

  discardCached(evidenceUri);
  expect(remove).toHaveBeenCalledExactlyOnceWith('หลักฐาน.pdf');
});

it('วันที่ในใบลากรอกปี พ.ศ. ได้ ส่งไปเป็น ค.ศ. และบอกช่องที่ผิด', () => {
  expect(normalizeDocumentDates({ facility: ' รพ. ', documentDate: '2569-12-01', leaveStartDate: '2026-12-01', leaveEndDate: '' }))
    .toEqual({ ok: true, value: { facility: 'รพ.', documentDate: '2026-12-01', leaveStartDate: '2026-12-01', leaveEndDate: '' } });
  expect(normalizeDocumentDates({ ...EMPTY_DOCUMENT_DETAILS, leaveEndDate: '1/12/2569' }))
    .toMatchObject({ ok: false, message: expect.stringContaining('วันสิ้นสุดลา') });
});

it('เน็ตหลุดตอนส่ง ถือว่าส่งถึงเมื่อทุกคาบมีคำขอที่ยังไม่ถูกปฏิเสธ', () => {
  const request = (sessionId: string, status: 'pending' | 'approved' | 'rejected') => ({ sessionId, status });
  expect(coversSessions([request('a', 'pending'), request('b', 'approved')], ['a', 'b'])).toBe(true);
  expect(coversSessions([request('a', 'pending'), request('b', 'rejected')], ['a', 'b'])).toBe(false);
  expect(coversSessions([], ['a'])).toBe(false);
  expect(coversSessions([], [])).toBe(false);
});

it('กรองใบลาตามสถานะ วิชา และวันที่ของคาบ', () => {
  const leave = (id: string, status: string, courseId: string, onDate: string) => ({ id, status, session: { courseId, onDate } }) as unknown as LeaveRequest;
  const all = [leave('a', 'pending', 'c1', '2026-12-24'), leave('b', 'approved', 'c2', '2026-12-24'), leave('c', 'approved', 'c1', '2026-12-20')];
  const ids = (filter: Partial<typeof NO_LEAVE_FILTER>) => filterLeaves(all, { ...NO_LEAVE_FILTER, ...filter }).map(({ id }) => id).join('');
  expect(ids({})).toBe('abc');
  expect(ids({ status: 'approved' })).toBe('bc');
  expect(ids({ courseId: 'c1' })).toBe('ac');
  expect(ids({ days: { from: '2026-12-24', to: '2026-12-24' } })).toBe('ab');
  expect(ids({ days: { from: '2026-12-20', to: '2026-12-24' } })).toBe('abc');
  expect(ids({ courseId: 'c1', days: { from: '2026-12-24', to: '2026-12-24' } })).toBe('a');
  expect(ids({ status: 'rejected' })).toBe('');
});

it('วันที่ส่งใบลาเป็นวันตามเวลาไทย', () => {
  expect(sentOn('2026-12-23T18:30:00.000Z')).toBe('2026-12-24');
  expect(sentOn('2026-12-24T16:59:00.000Z')).toBe('2026-12-24');
});

it('เปลี่ยนวันเริ่มไปหลังวันสิ้นสุดหรือล้างวันเริ่ม แล้ววันสิ้นสุดเดิมหายไป', () => {
  const dates = { ...EMPTY_DOCUMENT_DETAILS, leaveStartDate: '2026-12-20', leaveEndDate: '2026-12-22' };
  expect(setDocumentDate(dates, 'leaveStartDate', '2026-12-22').leaveEndDate).toBe('2026-12-22');
  expect(setDocumentDate(dates, 'leaveStartDate', '2026-12-23').leaveEndDate).toBe('');
  expect(setDocumentDate(dates, 'leaveStartDate', '').leaveEndDate).toBe('');
  expect(setDocumentDate(dates, 'documentDate', '2026-12-30')).toEqual({ ...dates, documentDate: '2026-12-30' });
});

it('วันที่ที่อ่านจากหลักฐานเป็น ค.ศ. เสมอ และค่าที่ใช้ไม่ได้กลายเป็นว่าง', () => {
  expect(readableDetails({ facility: 'รพ.', documentDate: '2569-12-01', leaveStartDate: '1/12/69', leaveEndDate: '' }))
    .toEqual({ facility: 'รพ.', documentDate: '2026-12-01', leaveStartDate: '', leaveEndDate: '' });
});

it('เติมจากหลักฐานเฉพาะช่องที่ว่าง และไม่ให้ช่วงวันลากลับหัว', () => {
  const read = { facility: 'รพ. ตัวอย่าง', documentDate: '2026-12-20', leaveStartDate: '2026-12-20', leaveEndDate: '2026-12-21' };
  expect(fillDetails(EMPTY_DOCUMENT_DETAILS, read)).toEqual(read);
  expect(fillDetails({ ...EMPTY_DOCUMENT_DETAILS, facility: 'พิมพ์เอง', leaveStartDate: '2026-12-19' }, read)).toEqual({ ...read, facility: 'พิมพ์เอง', leaveStartDate: '2026-12-19' });
  // API ไม่รับวันสิ้นสุดที่อยู่ก่อนวันเริ่ม หรือไม่มีวันเริ่ม
  expect(fillDetails({ ...EMPTY_DOCUMENT_DETAILS, leaveStartDate: '2026-12-24' }, read)).toMatchObject({ leaveStartDate: '2026-12-24', leaveEndDate: '' });
  expect(fillDetails(EMPTY_DOCUMENT_DETAILS, { ...read, leaveStartDate: 'อ่านไม่ออก' })).toMatchObject({ leaveStartDate: '', leaveEndDate: '' });
});

it.each([
  ['2026-12-25', '2026-12-27', ['2026-12-24', '2026-12-28']],
  // ไม่บอกวันสิ้นสุด นับเป็นลาวันเดียว
  ['2026-12-25', '', ['2026-12-24', '2026-12-27', '2026-12-28']],
  ['', '', []],
])('คาบที่อยู่นอกวันลา %s ถึง %s', (leaveStartDate, leaveEndDate, outside) => {
  const sessions = ['2026-12-24', '2026-12-25', '2026-12-27', '2026-12-28'].map(onDate => ({ onDate }));
  expect(outsideLeave({ ...EMPTY_DOCUMENT_DETAILS, leaveStartDate, leaveEndDate }, sessions).map(({ onDate }) => onDate)).toEqual(outside);
});

it('ลาวันเดียว วันสิ้นสุดที่อ่านได้เป็นวันเดียวกับวันเริ่มไม่หาย', () => {
  const read = { ...EMPTY_DOCUMENT_DETAILS, leaveStartDate: '2026-12-24', leaveEndDate: '2026-12-24' };
  expect(fillDetails(EMPTY_DOCUMENT_DETAILS, read)).toMatchObject({ leaveStartDate: '2026-12-24', leaveEndDate: '2026-12-24' });
  expect(setDocumentDate(read, 'leaveStartDate', '2026-12-24').leaveEndDate).toBe('2026-12-24');
});
