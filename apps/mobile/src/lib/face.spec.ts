import { beforeEach, expect, it, vi } from 'vitest';
import { discardCached, prepareCard, prepareDocument, takenOn, uploadPose, verifyIdentity } from './face';

const mocks = vi.hoisted(() => ({
  resize: vi.fn(), renderAsync: vi.fn(), saveAsync: vi.fn(), releaseImage: vi.fn(), releaseContext: vi.fn(), remove: vi.fn(), apiFetch: vi.fn(),
}));
vi.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: { manipulate: () => ({ resize: mocks.resize, renderAsync: mocks.renderAsync, release: mocks.releaseContext }) },
}));
vi.mock('expo-file-system', () => ({
  File: class extends File { exists = true; constructor(readonly uri: string) { super(['x'], 'x.jpg'); } delete() { mocks.remove(this.uri); } },
  Paths: { cache: { uri: 'file:///cache/' } },
}));
vi.mock('./api', () => ({ apiFetch: mocks.apiFetch }));

const big = { uri: 'file:///cache/big.jpg', width: 4032, height: 3024 };
beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.renderAsync.mockResolvedValue({ saveAsync: mocks.saveAsync, release: mocks.releaseImage });
  mocks.saveAsync.mockResolvedValue({ uri: 'file:///cache/small.jpg' });
});

it('ย่อรูปเอกสารและคืนหน่วยความจำทุกครั้ง', async () => {
  await expect(prepareDocument(big)).resolves.toBe('file:///cache/small.jpg');
  expect(mocks.resize).toHaveBeenCalledWith({ width: 2400 });
  expect(mocks.releaseImage).toHaveBeenCalledOnce();
  expect(mocks.releaseContext).toHaveBeenCalledOnce();
});

it('แปลงรูปไม่สำเร็จก็ยังคืนหน่วยความจำ', async () => {
  mocks.saveAsync.mockRejectedValue(new Error('disk full'));
  await expect(prepareDocument(big)).rejects.toThrow('disk full');
  expect(mocks.releaseImage).toHaveBeenCalledOnce();
  mocks.renderAsync.mockRejectedValue(new Error('bad image'));
  await expect(prepareDocument(big)).rejects.toThrow('bad image');
  expect(mocks.releaseContext).toHaveBeenCalledTimes(2);
});

it('ลบรูปหน้าที่ย่อแล้วหลังส่ง ทั้งสำเร็จและไม่สำเร็จ', async () => {
  mocks.apiFetch.mockResolvedValueOnce({ done: [] }).mockRejectedValueOnce(new Error('x'));
  await uploadPose('left', big);
  await expect(uploadPose('left', big)).rejects.toThrow('x');
  expect(mocks.remove.mock.calls).toEqual([['file:///cache/small.jpg'], ['file:///cache/small.jpg']]);
});

it('ไม่ลบไฟล์นอก cache ของแอป', () => {
  discardCached('file:///photos/me.jpg');
  discardCached(null);
  expect(mocks.remove).not.toHaveBeenCalled();
});

it('อ่านวันที่จับภาพหน้าจอจากไฟล์รูปหรือชื่อไฟล์', () => {
  expect(takenOn({ exif: { DateTimeOriginal: '2026:12:25 11:07:02' }, fileName: 'IMG_1.PNG' })).toBe('2026-12-25');
  expect(takenOn({ exif: { DateTimeDigitized: '2026:12:24 09:00:00' } })).toBe('2026-12-24');
  for (const fileName of ['Screenshot_20261225-113304.png', 'Screenshot_20261225_113304_DPU.jpg', 'Screenshot_2026-12-25-11-33-04-1.png']) {
    expect(takenOn({ exif: null, fileName })).toBe('2026-12-25');
  }
});

it('วันที่ในรูปมาก่อนชื่อไฟล์ และไม่ใช้วันที่แก้ภาพ', () => {
  expect(takenOn({ exif: { DateTimeOriginal: '2026:12:01 10:00:00' }, fileName: 'Screenshot_20261225-113304.png' })).toBe('2026-12-01');
  expect(takenOn({ exif: { DateTime: '2026:12:25 10:00:00' }, fileName: 'card.png' })).toBeNull();
  expect(takenOn({ exif: {}, fileName: '1000012345.png' })).toBeNull();
  expect(takenOn({})).toBeNull();
});

it('เครื่องที่ใช้ปี พ.ศ. หรือช่องวันที่ในรูปว่าง ก็ยังอ่านวันได้', () => {
  expect(takenOn({ exif: { DateTimeOriginal: '2569:12:25 11:07:02' } })).toBe('2026-12-25');
  expect(takenOn({ fileName: 'Screenshot_25691225-113304.png' })).toBe('2026-12-25');
  for (const blank of ['', '0000:00:00 00:00:00', '    :  :     :  :  ', null]) {
    expect(takenOn({ exif: { DateTimeOriginal: blank }, fileName: 'Screenshot_20261225-113304.png' })).toBe('2026-12-25');
    expect(takenOn({ exif: { DateTimeOriginal: blank }, fileName: 'card.png' })).toBeNull();
  }
});

it('ส่งวันที่จับภาพไปกับบัตร ไม่รู้วันก็ไม่ส่ง', async () => {
  mocks.apiFetch.mockResolvedValue({ done: ['front'] });
  await verifyIdentity({ uri: 'file:///cache/card.jpg', takenOn: '2026-12-25' }, big);
  await verifyIdentity({ uri: 'file:///cache/card.jpg', takenOn: null }, big);
  const sent = mocks.apiFetch.mock.calls.map(([, options]) => (options.body as FormData).get('cardTakenOn'));
  expect(sent).toEqual(['2026-12-25', null]);
});

it('รูปแนวตั้งย่อตามด้านสูง รูปที่เล็กพอแล้วไม่ย่อ', async () => {
  await prepareCard({ uri: 'file:///cache/card.png', width: 1290, height: 2796 });
  expect(mocks.resize.mock.calls).toEqual([[{ height: 1600 }]]);
  mocks.resize.mockClear();
  await prepareCard({ uri: 'file:///cache/card.png', width: 900, height: 1600 });
  expect(mocks.resize).not.toHaveBeenCalled();
  await prepareDocument({ uri: 'file:///cache/square.png', width: 3000, height: 3000 });
  expect(mocks.resize.mock.calls).toEqual([[{ width: 2400 }]]);
});

it('รูปหน้าที่เล็กพออยู่แล้วส่งรูปเดิม และไม่ลบรูปที่ยังใช้แสดงอยู่', async () => {
  const small = { uri: 'file:///cache/small.jpg', width: 1280, height: 960 };
  mocks.apiFetch.mockResolvedValue({ done: ['left'] });
  await uploadPose('left', small);
  await verifyIdentity({ uri: 'file:///cache/card.jpg', takenOn: null }, small);
  expect(mocks.renderAsync).not.toHaveBeenCalled();
  expect(mocks.remove).not.toHaveBeenCalled();
});

it('ยืนยันบัตร ส่งบัตรกับรูปหน้าที่ย่อแล้ว รอนาน 60 วินาที แล้วลบเฉพาะรูปที่ย่อ', async () => {
  mocks.apiFetch.mockResolvedValueOnce({ done: ['front'] }).mockRejectedValueOnce(new Error('ไม่ผ่าน'));
  const card = { uri: 'file:///cache/card.jpg', takenOn: null };
  await verifyIdentity(card, big);
  await expect(verifyIdentity(card, big)).rejects.toThrow('ไม่ผ่าน');
  const [path, options, timeout] = mocks.apiFetch.mock.calls[0];
  const form = options.body as FormData;
  expect([path, options.method, timeout]).toEqual(['/me/identity', 'POST', 60_000]);
  expect([form.get('card'), form.get('face')].every((file) => file instanceof File)).toBe(true);
  expect(mocks.resize).toHaveBeenCalledWith({ width: 1280 });
  expect(mocks.remove.mock.calls).toEqual([['file:///cache/small.jpg'], ['file:///cache/small.jpg']]);
});
