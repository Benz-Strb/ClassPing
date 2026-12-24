import { afterEach, expect, it, vi } from 'vitest';
import { discardCached } from './face';
import { coversSessions, EMPTY_DOCUMENT_DETAILS, normalizeDocumentDates, previewLeave, submitLeave } from './leave';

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

  await expect(submitLeave(sessions, 'ลาป่วย', evidenceUri, details)).resolves.toEqual(pending);

  expect(fetch).toHaveBeenCalledOnce();
  const [url, request] = fetch.mock.calls[0];
  expect(url).toBe('http://localhost:8081/api/leave-requests');
  expect(request?.method).toBe('POST');
  const form = request?.body as FormData;
  expect(form.get(field)).toBe(value);
  expect(form.has(otherField)).toBe(false);
  expect(form.get('reason')).toBe('ลาป่วย');
  expect(form.get('documentDetails')).toBe(JSON.stringify(details));
  expect(form.get('evidence')).toMatchObject({ name: 'หลักฐาน.pdf', type: 'application/pdf' });
});

it.each([
  [400, 'UNSUPPORTED_EVIDENCE'],
  [409, 'LEAVE_REQUEST_DUPLICATE'],
  [413, 'EVIDENCE_TOO_LARGE'],
  [429, 'RATE_LIMITED'],
])('keeps a failed submission available to retry (%i %s)', async (status, code) => {
  const fetch = stubApi(status, { error: { code, message: 'ส่งคำขอลาไม่สำเร็จ' } });

  await expect(submitLeave(['session-one'], 'ลาป่วย', evidenceUri)).rejects.toMatchObject({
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
