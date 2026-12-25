import { apiGet } from './api';

// โหลดข้อมูลของทุกแท็บไว้ก่อน คำขอที่ซ้ำกับหน้าที่เปิดอยู่ใช้ร่วมกัน โหลดไม่ได้ก็ปล่อยให้หน้านั้นโหลดเองตอนเปิด
export async function prepareTabs() {
  await Promise.allSettled(['/me/studies', '/me/timetable', '/me/reports/attendance', '/leave-requests/sessions', '/leave-requests/mine'].map(path => apiGet(path)));
}
