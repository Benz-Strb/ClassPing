import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ os: 'android', copied: [] as [string, string][], broken: false }));
const getDocumentAsync = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({ Platform: { get OS() { return state.os; } } }));
vi.mock('expo-document-picker', () => ({ getDocumentAsync }));
vi.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache/' } },
  File: class {
    uri: string;
    constructor(at: string | { uri: string }, name?: string) { this.uri = name ? `${(at as { uri: string }).uri}${name}` : (at as string); }
    copy(to: { uri: string }) {
      if (state.broken) return Promise.reject(new Error('unreadable'));
      state.copied.push([this.uri, to.uri]);
      return Promise.resolve();
    }
  },
}));

const { pickDocument } = await import('./pick-document');
const picked = (uri: string, name: string) => getDocumentAsync.mockResolvedValue({ canceled: false, assets: [{ uri, name }] });
beforeEach(() => { state.os = 'android'; state.copied = []; state.broken = false; getDocumentAsync.mockReset(); });

it('Android คัดลอกไฟล์ที่เลือกมาไว้ในที่ที่แอปอ่านได้เอง', async () => {
  picked('content://downloads/31', 'ตารางเรียน.PDF');
  const file = await pickDocument();
  expect(getDocumentAsync.mock.calls[0][0]).toMatchObject({ copyToCacheDirectory: false, multiple: false });
  expect(file).toEqual({ uri: expect.stringMatching(/^file:\/\/\/cache\/document-\d+\.pdf$/), name: 'ตารางเรียน.PDF' });
  expect(state.copied).toEqual([['content://downloads/31', file!.uri]]);
});

it('iPhone ใช้สำเนาที่ระบบเตรียมให้', async () => {
  state.os = 'ios';
  picked('file:///cache/DocumentPicker/a.pdf', 'a.pdf');
  expect(await pickDocument()).toEqual({ uri: 'file:///cache/DocumentPicker/a.pdf', name: 'a.pdf' });
  expect(getDocumentAsync.mock.calls[0][0]).toMatchObject({ copyToCacheDirectory: true });
  expect(state.copied).toEqual([]);
});

it('ปิดหน้าต่างเลือกไฟล์ไม่ได้อะไรกลับมา', async () => {
  getDocumentAsync.mockResolvedValue({ canceled: true, assets: null });
  expect(await pickDocument()).toBeNull();
});

it('อ่านไฟล์ต้นทางไม่ได้ ไม่บอกว่าต่อเซิร์ฟเวอร์ไม่ได้', async () => {
  picked('content://drive/1', 'a.pdf');
  state.broken = true;
  await expect(pickDocument()).rejects.toThrow('เปิดไฟล์นี้ไม่ได้ กรุณาเลือกไฟล์อื่น');
});
