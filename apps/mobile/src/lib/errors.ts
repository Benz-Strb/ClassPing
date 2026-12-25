const RATE_LIMITED_TEXT = 'ส่งคำขอถี่เกินไป รอสักครู่แล้วลองใหม่';

// ข้อความตอนอ่านหลักฐานลาไม่สำเร็จ
export function previewErrorMessage(e: unknown) {
  const code = (e as { code?: string } | null)?.code;
  const message = e instanceof Error ? e.message : '';
  if (code === 'RATE_LIMITED') return message || RATE_LIMITED_TEXT;
  return `${message || 'อ่านหลักฐานไม่สำเร็จ'} — กรอกเหตุผลและส่งให้อาจารย์ตรวจเองได้`;
}

// ข้อความจาก Google หรือ Supabase เป็นภาษาอังกฤษ ไม่เอามาโชว์
export function loginErrorMessage(e: unknown) {
  if (!(e instanceof Error)) return 'เข้าสู่ระบบไม่สำเร็จ';
  if (e.name === 'AuthRetryableFetchError') return 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง';
  return /[\u0e00-\u0e7f]/.test(e.message) ? e.message : 'เข้าสู่ระบบไม่สำเร็จ';
}

export const defaultErrorText = (status: number) =>
  status === 429 ? RATE_LIMITED_TEXT : 'เรียกระบบไม่สำเร็จ';
