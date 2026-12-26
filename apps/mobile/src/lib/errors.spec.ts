import { expect, it } from 'vitest';
import { errorMessage, loginErrorMessage, previewErrorMessage } from './errors';

it('เข้าสู่ระบบไม่ได้ บอกเป็นภาษาไทยเสมอ ไม่โชว์ข้อความภาษาอังกฤษของระบบ', () => {
  expect(loginErrorMessage(Object.assign(new Error('Network request failed'), { name: 'AuthRetryableFetchError' }))).toBe('ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง');
  expect(loginErrorMessage(new Error('Database error saving new user'))).toBe('เข้าสู่ระบบไม่สำเร็จ');
  expect(loginErrorMessage(new Error('เปิดหน้า Google ไม่ได้'))).toBe('เปิดหน้า Google ไม่ได้');
  expect(loginErrorMessage('x')).toBe('เข้าสู่ระบบไม่สำเร็จ');
});

it('ข้อความจากระบบเราเป็นไทย เอามาโชว์ได้ ของเครื่องเป็นอังกฤษ ใช้ข้อความสำรอง', () => {
  expect(errorMessage(new Error('บันทึกไม่สำเร็จ'), 'ลองใหม่')).toBe('บันทึกไม่สำเร็จ');
  expect(errorMessage(new Error('Failed to capture image'), 'ลองใหม่')).toBe('ลองใหม่');
  expect(errorMessage(undefined, 'ลองใหม่')).toBe('ลองใหม่');
});

it('อ่านหลักฐานไม่สำเร็จ ไม่โชว์ข้อความอังกฤษ', () => {
  expect(previewErrorMessage(new Error('Unexpected token <'))).toBe('อ่านหลักฐานไม่สำเร็จ — กรอกเหตุผลและส่งให้อาจารย์ตรวจเองได้');
  expect(previewErrorMessage(new Error('บริการอ่านยังไม่พร้อม'))).toBe('บริการอ่านยังไม่พร้อม — กรอกเหตุผลและส่งให้อาจารย์ตรวจเองได้');
});
