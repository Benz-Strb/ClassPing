import { describe, expect, it } from 'vitest';
import { getMobileAuthRedirectUri } from './auth-redirect';

describe('getMobileAuthRedirectUri', () => {
  it('ใช้ deep link ของ ClassPing ใน Development Build', () => {
    expect(getMobileAuthRedirectUri(false, '192.168.1.10:8081')).toBe('classping://auth/callback');
  });

  it('ใช้ลิงก์ exp:// เมื่อเปิดใน Expo Go', () => {
    expect(getMobileAuthRedirectUri(true, 'BMac.local:8081')).toBe('exp://BMac.local:8081/--/auth/callback');
  });

  it('ใช้ที่อยู่ของลิงก์แชร์เมื่อเปิดผ่าน tunnel', () => {
    expect(getMobileAuthRedirectUri(true, 'demo.trycloudflare.com/')).toBe('exp://demo.trycloudflare.com/--/auth/callback');
  });

  it('ไม่รู้ที่อยู่เซิร์ฟเวอร์ ใช้ deep link ของ ClassPing', () => {
    expect(getMobileAuthRedirectUri(true, undefined)).toBe('classping://auth/callback');
  });

  it.each(['192.168.1.10:8081', '10.0.2.2:8082', '172.20.10.2'])('เปิดด้วยเลข IP %s บอกก่อน เพราะ Supabase ไม่พากลับมา', (host) => {
    expect(() => getMobileAuthRedirectUri(true, host)).toThrow('เปิดแอปด้วยเลข IP เข้าสู่ระบบไม่ได้');
    expect(getMobileAuthRedirectUri(false, host)).toBe('classping://auth/callback');
  });

  it('เครื่องตัวเอง 127.0.0.1 ใช้ได้', () => {
    expect(getMobileAuthRedirectUri(true, '127.0.0.1:8091')).toBe('exp://127.0.0.1:8091/--/auth/callback');
  });
});
