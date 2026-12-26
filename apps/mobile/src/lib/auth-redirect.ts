// Expo Go ไม่รู้จัก scheme classping:// ต้องใช้ลิงก์ exp:// ของ Expo Go แทน
// (ต้องมี exp://** ใน Redirect URLs ของ Supabase ใช้ช่วงพัฒนาเท่านั้น)
// ประกอบลิงก์เอง เพราะ Linking.createURL บน Expo Go ของ Android คืน classping:// ทำให้ล็อกอินแล้วไม่กลับเข้าแอป
export function getMobileAuthRedirectUri(inExpoGo: boolean, hostUri: string | undefined): string {
  if (inExpoGo && hostUri) {
    return `exp://${hostUri.replace(/\/+$/, '')}/--/auth/callback`;
  }

  return 'classping://auth/callback';
}
