import { expect, it } from 'vitest';
import { close, courseAt, goBack, goTo, open, replaceCourse, startAt } from './places';

const course = { id: 'c1' };

it('เปิดวิชาจากตารางเรียนแล้วย้อนกลับ อยู่ที่ตารางเรียน ไม่ไปแท็บรายวิชา', () => {
  const place = open(startAt('home'), { course });
  expect(place.tab).toBe('home');
  expect(courseAt(place, 'home')).toEqual(course);
  expect(courseAt(place, 'courses')).toBeNull();
  expect(goBack(place)).toEqual(startAt('home'));
});
it('จัดการตารางเรียนจากบัญชีแล้วย้อนกลับ อยู่ที่บัญชี', () => {
  const place = open(startAt('account'), 'upload');
  expect(place.tab).toBe('account');
  expect(goBack(place)).toEqual(startAt('account'));
});
it('สลับแท็บไปมา หน้าที่เปิดค้างไว้ของแต่ละแท็บยังอยู่ และย้อนกลับทีละชั้น', () => {
  const form = open(startAt('leave'), 'form');
  const back = goTo(goTo(form, 'home'), 'leave');
  expect(back.opened.leave).toBe('form');
  const list = goBack(back)!;
  expect(list.tab).toBe('leave');
  expect(goBack(list)?.tab).toBe('home');
});
it('อยู่หน้าแรกสุดแล้วปล่อยให้เครื่องปิดแอป', () => expect(goBack(startAt('home'))).toBeNull());
it('กดแท็บเดิมซ้ำกลับไปหน้าแรกของแท็บ แท็บอื่นไม่เปลี่ยน', () => {
  const place = goTo(open(open(startAt('courses'), { course }), { course }), 'home');
  const again = goTo(open(place, { course: { uploaded: 'x' } }), 'home');
  expect(courseAt(again, 'home')).toBeNull();
  expect(courseAt(again, 'courses')).toEqual(course);
});
it('ปิดหน้าของแท็บอื่นได้โดยไม่ย้ายแท็บ เช่นส่งใบลาเสร็จตอนอยู่หน้าอื่น', () => {
  const place = close(goTo(open(startAt('leave'), 'form'), 'home'), 'leave');
  expect(place.tab).toBe('home');
  expect(place.opened.leave).toBeUndefined();
});
it('เชื่อมวิชาเสร็จหลังปิดหน้าหรือย้ายแท็บไปแล้ว ไม่ดึงกลับมา', () => {
  const before = { uploaded: 'x' };
  const place = open(startAt('home'), { course: before });
  expect(courseAt(replaceCourse(place, 'home', before, course), 'home')).toEqual(course);
  expect(replaceCourse(goTo(place, 'leave'), 'home', before, course).tab).toBe('leave');
  expect(replaceCourse(close(place), 'home', before, course)).toEqual(close(place));
});
it('หน้าที่เปิดอยู่ไม่ใช่วิชา เช่นแบบฟอร์มลา ไม่บอกว่าเป็นวิชา', () => {
  expect(courseAt(open(startAt('leave'), 'form'), 'leave')).toBeNull();
  expect(courseAt(startAt('leave'), 'leave')).toBeNull();
});
it('รายการแจ้งเตือนเปิดค้างไว้ ไปดูใบลาแล้วกลับหน้าแรก ยังอยู่ที่รายการ', () => {
  const place = goTo(open(startAt('home'), 'notices'), 'leave');
  expect(goBack(place)).toEqual(open(startAt('home'), 'notices'));
  expect(goBack(goBack(place)!)).toEqual(startAt('home'));
});
