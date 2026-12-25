import { beforeEach, expect, it, vi } from 'vitest';
import { discardCached, prepareDocument, uploadPose } from './face';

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
