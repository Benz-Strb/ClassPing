import type { AgendaItem } from './agenda';

export type Tab = 'home' | 'courses' | 'leave' | 'account';
export type CourseRef = AgendaItem['course'];
// หน้าที่เปิดซ้อนอยู่ในแท็บ course มาจากแท็บตารางเรียนหรือรายวิชา
export type Opened = { course: CourseRef } | 'upload' | 'form' | 'notices' | 'noticeSettings';

export interface Place {
  tab: Tab;
  // แต่ละแท็บจำหน้าที่เปิดค้างไว้ของตัวเอง ย้อนกลับแล้วจึงอยู่ที่เดิมเสมอ
  opened: Partial<Record<Tab, Opened>>;
}

export const startAt = (tab: Tab): Place => ({ tab, opened: {} });
export const open = (place: Place, page: Opened): Place => ({ ...place, opened: { ...place.opened, [place.tab]: page } });
export const close = (place: Place, tab = place.tab): Place => ({ ...place, opened: { ...place.opened, [tab]: undefined } });
// กดแท็บที่อยู่แล้วซ้ำ กลับไปหน้าแรกของแท็บนั้น
export const goTo = (place: Place, tab: Tab): Place => tab === place.tab ? close(place) : { ...place, tab };
// ปุ่มย้อนกลับของเครื่อง null คือไม่มีที่ให้กลับแล้ว
export function goBack(place: Place): Place | null {
  if (place.opened[place.tab]) return close(place);
  return place.tab === 'home' ? null : { ...place, tab: 'home' };
}
// เชื่อมวิชาจากตารางเข้าระบบเสร็จ เปลี่ยนไปหน้าวิชาจริง ถ้าระหว่างรอปิดหน้านั้นไปแล้วไม่ต้องเปิดขึ้นมาอีก
export function replaceCourse(place: Place, tab: Tab, before: CourseRef, course: CourseRef): Place {
  return courseAt(place, tab) === before ? { ...place, opened: { ...place.opened, [tab]: { course } } } : place;
}
export const courseAt = (place: Place, tab: Tab): CourseRef | null => {
  const page = place.opened[tab];
  return page && typeof page === 'object' ? page.course : null;
};
