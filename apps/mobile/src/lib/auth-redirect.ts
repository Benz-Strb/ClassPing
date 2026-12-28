// Expo Go ไม่รู้จัก scheme classping:// ต้องใช้ลิงก์ exp:// ของ Expo Go แทน
// (ต้องมี exp://** ใน Redirect URLs ของ Supabase ใช้ช่วงพัฒนาเท่านั้น)
// ประกอบลิงก์เอง เพราะ Linking.createURL บน Expo Go ของ Android คืน classping:// ทำให้ล็อกอินแล้วไม่กลับเข้าแอป
export function getMobileAuthRedirectUri(inExpoGo: boolean, hostUri: string | undefined): string {
  if (inExpoGo && hostUri) {
    // Supabase ไม่ส่งกลับมาที่เลข IP ไม่ว่าจะตั้ง Redirect URLs ไว้ยังไง ถ้าปล่อยไปจะไปค้างที่ localhost:3000
    if (/^\d+(\.\d+){3}(:|\/|$)/.test(hostUri) && !hostUri.startsWith('127.')) {
      throw new Error('เปิดแอปด้วยเลข IP เข้าสู่ระบบไม่ได้ ใช้ลิงก์แชร์หรือชื่อเครื่องแทน');
    }
    return `exp://${hostUri.replace(/\/+$/, '')}/--/auth/callback`;
  }

  return 'classping://auth/callback';
}
