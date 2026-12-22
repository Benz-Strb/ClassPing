// บอกสาเหตุที่ภาพสดไม่มา จากข้อความ error ของ reader.js (MediaMTX)
export function liveProblem(error: unknown): string {
  const text = String(error);
  // เซิร์ฟเวอร์วิดีโอทำงานอยู่ แต่กล้องไม่ได้ส่งภาพเข้ามา
  if (/stream not found/i.test(text)) return "กล้องยังไม่ส่งภาพมา";
  // แต่ละเบราว์เซอร์ใช้ข้อความต่างกัน (Chrome, Firefox, Safari)
  if (/failed to fetch|networkerror|load failed/i.test(text))
    return "ต่อเซิร์ฟเวอร์วิดีโอไม่ได้";
  return "ภาพหลุด";
}
