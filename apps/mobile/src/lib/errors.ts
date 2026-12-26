const RATE_LIMITED_TEXT = 'ส่งคำขอถี่เกินไป รอสักครู่แล้วลองใหม่';

// ข้อความตอนอ่านหลักฐานลาไม่สำเร็จ
export function previewErrorMessage(e: unknown) {
  const code = (e as { code?: string } | null)?.code;
  if (code === 'RATE_LIMITED') return errorMessage(e, RATE_LIMITED_TEXT);
  return `${errorMessage(e, 'อ่านหลักฐานไม่สำเร็จ')} — กรอกเหตุผลและส่งให้อาจารย์ตรวจเองได้`;
}

// ข้อความจากระบบเราเป็นไทย ส่วนของเครื่องหรือไลบรารีเป็นอังกฤษ ไม่เอามาโชว์
export function errorMessage(e: unknown, fallback: string) {
  return e instanceof Error && /[\u0e00-\u0e7f]/.test(e.message) ? e.message : fallback;
}

export function loginErrorMessage(e: unknown) {
  if (e instanceof Error && e.name === 'AuthRetryableFetchError') return 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง';
  return errorMessage(e, 'เข้าสู่ระบบไม่สำเร็จ');
}

export const defaultErrorText = (status: number) =>
  status === 429 ? RATE_LIMITED_TEXT : 'เรียกระบบไม่สำเร็จ';
