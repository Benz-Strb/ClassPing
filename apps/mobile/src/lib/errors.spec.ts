import { expect, it } from 'vitest';
import { loginErrorMessage } from './errors';

it('เข้าสู่ระบบไม่ได้ บอกเป็นภาษาไทยเสมอ ไม่โชว์ข้อความภาษาอังกฤษของระบบ', () => {
  expect(loginErrorMessage(Object.assign(new Error('Network request failed'), { name: 'AuthRetryableFetchError' }))).toBe('ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง');
  expect(loginErrorMessage(new Error('Database error saving new user'))).toBe('เข้าสู่ระบบไม่สำเร็จ');
  expect(loginErrorMessage(new Error('เปิดหน้า Google ไม่ได้'))).toBe('เปิดหน้า Google ไม่ได้');
  expect(loginErrorMessage('x')).toBe('เข้าสู่ระบบไม่สำเร็จ');
});
