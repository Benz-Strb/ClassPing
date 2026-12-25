import { expect, it } from 'vitest';
import { displayName, facultyName, majorName } from './programs';

it('คณะและสาขาเปลี่ยนตามภาษา ไม่ว่าบัตรจะเป็นไทยหรืออังกฤษ', () => {
  for (const faculty of ['วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี', 'College of Engineering and Technology']) {
    expect(facultyName(faculty, 'th')).toBe('วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี');
    expect(facultyName(faculty, 'en')).toBe('College of Engineering and Technology');
    expect(facultyName(faculty, 'zh')).toBe('College of Engineering and Technology');
  }
  for (const major of ['สาขาวิชาวิศวกรรมคอมพิวเตอร์', 'สาขา วิศวกรรม คอมพิวเตอร์', 'Program in Computer Engineering', 'PROGRAM IN COMPUTER ENGINEERING']) {
    expect(majorName(major, 'th')).toBe('วิศวกรรมคอมพิวเตอร์');
    expect(majorName(major, 'en')).toBe('Computer Engineering');
  }
});

it('ไม่มีคู่แปล แสดงตามบัตร', () => {
  expect(facultyName('คณะใหม่', 'en')).toBe('คณะใหม่');
  expect(majorName('สาขาวิชาใหม่', 'en')).toBe('ใหม่');
  expect(majorName('Program in Something New', 'th')).toBe('Something New');
});

it('เลือกชื่อที่ตรงกับภาษา ไม่มีก็ใช้ชื่อที่มี', () => {
  const email = 'student@example.test';
  const both = { email, fullName: 'สมชาย ใจดี', googleName: 'Somchai Jaidee' };
  expect(displayName(both, 'th')).toBe('สมชาย ใจดี');
  expect(displayName(both, 'en')).toBe('Somchai Jaidee');
  expect(displayName(both, 'zh')).toBe('Somchai Jaidee');
  expect(displayName({ email, fullName: 'Somchai Jaidee', googleName: 'สมชาย ใจดี' }, 'th')).toBe('สมชาย ใจดี');
  // ชื่ออังกฤษจากบัตรมาก่อนชื่อใน Google
  expect(displayName({ email, fullName: 'Somchai Jaidee', googleName: 'somchai j' }, 'en')).toBe('Somchai Jaidee');
  expect(displayName({ email, fullName: 'สมชาย ใจดี' }, 'en')).toBe('สมชาย ใจดี');
  expect(displayName({ email, fullName: null, googleName: ' ' }, 'en')).toBe(email);
});
