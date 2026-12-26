import { describe, expect, it } from 'vitest';
import { getMobileAuthRedirectUri } from './auth-redirect';

describe('getMobileAuthRedirectUri', () => {
  it('ใช้ deep link ของ ClassPing ใน Development Build', () => {
    expect(getMobileAuthRedirectUri(false, '192.168.1.10:8081')).toBe('classping://auth/callback');
  });

  it('ใช้ลิงก์ exp:// เมื่อเปิดใน Expo Go', () => {
    expect(getMobileAuthRedirectUri(true, '192.168.1.10:8081')).toBe('exp://192.168.1.10:8081/--/auth/callback');
  });

  it('ใช้ที่อยู่ของลิงก์แชร์เมื่อเปิดผ่าน tunnel', () => {
    expect(getMobileAuthRedirectUri(true, 'demo.trycloudflare.com/')).toBe('exp://demo.trycloudflare.com/--/auth/callback');
  });

  it('ไม่รู้ที่อยู่เซิร์ฟเวอร์ ใช้ deep link ของ ClassPing', () => {
    expect(getMobileAuthRedirectUri(true, undefined)).toBe('classping://auth/callback');
  });
});
