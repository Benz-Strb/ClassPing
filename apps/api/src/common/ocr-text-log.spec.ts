import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatOcrText, writeOcrTextLog } from './ocr-text-log.js';

it('เก็บข้อความไทยต่อท้าย แยกนักศึกษาและประเภท พร้อมป้องกันชื่อไฟล์ออกนอกโฟลเดอร์', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ocr-log-'));
  vi.stubEnv('OCR_TEXT_LOG_DIR', directory);
  const student = { id: 'user-1', studentId: '650001', fullName: '../สมชาย/ใจดี' };
  try {
    await writeOcrTextLog(student, 'ใบลา', 'ลาป่วย\nวันที่ 11');
    await writeOcrTextLog(student, 'ใบลา', 'ข้อความครั้งที่สอง');
    await writeOcrTextLog(student, 'ตารางเรียน', 'CE360 จันทร์');
    await writeOcrTextLog({ ...student, studentId: '650002' }, 'ใบลา', 'อีกคน');
    const files = await readdir(directory);
    expect(files).toHaveLength(3);
    const leave = files.find((file) => file.startsWith('650001_') && file.endsWith('_ใบลา.txt'))!;
    const text = await readFile(join(directory, leave), 'utf8');
    expect(text).toContain('ลาป่วย\nวันที่ 11');
    expect(text).toContain('ข้อความครั้งที่สอง');
    expect(text).toContain('เลขนักศึกษา: 650001');
    expect(text.match(/===/g)).toHaveLength(4);
  } finally {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  }
});

it('ยังไม่มีโฟลเดอร์ก็สร้างให้', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ocr-log-'));
  vi.stubEnv('OCR_TEXT_LOG_DIR', join(root, 'ocr', 'text'));
  try {
    await writeOcrTextLog({ id: 'user-1', studentId: '650001', fullName: 'สมชาย ใจดี' }, 'ใบลา', 'ลาป่วย');
    expect(await readdir(join(root, 'ocr', 'text'))).toEqual(['650001_สมชาย ใจดี_ใบลา.txt']);
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});

it('ไม่บันทึกถ้าไม่ได้ตั้ง OCR_TEXT_LOG_DIR หรือรันแบบ production', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ocr-log-'));
  const student = { id: 'user-1', studentId: '650001', fullName: 'สมชาย ใจดี' };
  try {
    vi.stubEnv('OCR_TEXT_LOG_DIR', '');
    await expect(writeOcrTextLog(student, 'ใบลา', 'ลาป่วย')).resolves.toBeUndefined();
    vi.stubEnv('OCR_TEXT_LOG_DIR', directory);
    vi.stubEnv('NODE_ENV', 'production');
    await writeOcrTextLog(student, 'ใบลา', 'ลาป่วย');
    expect(await readdir(directory)).toEqual([]);
  } finally {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  }
});

describe('จัดข้อความให้อ่านง่าย', () => {
  it('ตารางเรียนแยกแต่ละวิชาและแต่ละวันเป็นบรรทัด', () => {
    expect(formatOcrText('ตารางเรียน', 'หัวกระดาษ\r\nCE360 ฐานข้อมูล จ. 09:00-12:00 พ. 13:00-15:00\nCE361 เครือข่าย อ. 09:00-12:00\nหมายเหตุ : ไม่มี'))
      .toBe('หัวกระดาษ\n\nรายวิชา 1\nCE360 ฐานข้อมูล\nจ. 09:00-12:00\nพ. 13:00-15:00\n\nรายวิชา 2\nCE361 เครือข่าย\nอ. 09:00-12:00\n\nหมายเหตุ : ไม่มี');
  });
  it('ใบลาเก็บตามที่อ่านได้ แค่ตัดช่องว่างกับบรรทัดว่างที่เกิน', () => {
    expect(formatOcrText('ใบลา', '  ใบลา \r\n\n\n\nCE360 จ. 09:00 ')).toBe('ใบลา\n\nCE360 จ. 09:00');
  });
});
