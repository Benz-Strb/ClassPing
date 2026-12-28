import { describe, expect, it } from 'vitest';
import { limitedMessage, tunnelFailure } from './tunnel-failure.mjs';

describe('สาเหตุที่ขอลิงก์แชร์ไม่ได้', () => {
  it('ขอบ่อยเกินไป Cloudflare พักไว้ ไม่ลองซ้ำ', () => {
    expect(tunnelFailure(['INF Requesting new quick Tunnel on trycloudflare.com...', 'quick tunnel provisioning failed with status 429'])).toBe('limited');
  });

  it.each([
    'quick tunnel provisioning failed with status 503',
    'failed to request quick Tunnel: context deadline exceeded',
    'ได้ลิงก์แล้วแต่ยังต่อไม่ติดใน 30 วิ',
  ])('ล่มชั่วคราว ลองใหม่ได้: %s', (line) => {
    expect(tunnelFailure(['INF x', line])).toBe('retry');
  });

  it('สาเหตุอื่น ให้ดู log', () => {
    expect(tunnelFailure(['unknown flag: --nope'])).toBe('other');
  });

  it('บอกเวลาที่ลองใหม่ได้ ปัดขึ้นเป็นนาที', () => {
    const now = new Date(2026, 11, 28, 21, 12, 0);
    expect(limitedMessage(3499, now)).toBe('ขอลิงก์แชร์บ่อยเกินไป Cloudflare ให้รอถึง 22:11 น. แล้วค่อยลองใหม่');
    expect(limitedMessage(null, now)).toBe('ขอลิงก์แชร์บ่อยเกินไป Cloudflare ให้รอก่อน ลองใหม่ในอีก 1 ชั่วโมง');
  });
});
