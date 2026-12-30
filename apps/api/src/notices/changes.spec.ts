import { classChange, examChange, stateOn } from './changes.js';

const usual = { start: '09:00', end: '12:00', roomId: 'a' };
const room = { ...usual, roomId: 'b' };
const time = { ...usual, start: '13:00', end: '16:00' };

describe('คาบเรียน', () => {
  it('แก้กลับก่อนส่ง ถือว่าไม่มีอะไรเปลี่ยน', () => {
    expect(classChange(usual, { ...usual }, usual)).toBeNull();
    expect(classChange(null, null, usual)).toBeNull();
    expect(classChange(room, { ...room }, usual)).toBeNull();
  });

  it('บอกว่างด ย้ายห้อง เปลี่ยนเวลา หรือทั้งคู่', () => {
    expect(classChange(usual, null, usual)).toBe('cancelled');
    expect(classChange(room, null, usual)).toBe('cancelled');
    expect(classChange(usual, room, usual)).toBe('room');
    expect(classChange(usual, time, usual)).toBe('time');
    expect(classChange(usual, { ...usual, end: '11:00' }, usual)).toBe('time');
    expect(classChange(usual, { ...time, roomId: 'b' }, usual)).toBe('both');
  });

  it('กลับไปเหมือนตารางปกติ บอกว่าเรียนตามเดิม', () => {
    expect(classChange(null, usual, usual)).toBe('back');
    expect(classChange(room, usual, usual)).toBe('back');
  });

  it('เคยงดแล้วกลับมาเรียนคนละแบบ เทียบกับตารางปกติ', () => {
    expect(classChange(null, room, usual)).toBe('room');
    expect(classChange(null, time, usual)).toBe('time');
  });

  it('ย้ายสองครั้ง เทียบกับที่บอกไปล่าสุด', () => {
    expect(classChange(room, { ...room, start: '10:00' }, usual)).toBe('time');
  });

  it('สภาพของวันนั้นมาจากตารางกับที่เปลี่ยนเฉพาะวัน', () => {
    const schedule = { startTime: '09:00', endTime: '12:00', roomId: 'a' };
    const change = { cancelled: false, roomId: null, startTime: null, endTime: null };
    expect(stateOn(schedule, null)).toEqual(usual);
    expect(stateOn(schedule, { ...change, cancelled: true })).toBeNull();
    expect(stateOn(schedule, { ...change, roomId: 'b' })).toEqual(room);
    expect(stateOn(schedule, { ...change, startTime: '13:00', endTime: '16:00' })).toEqual(time);
  });
});

describe('สอบ', () => {
  const exam = { startsAt: '2027-01-08T02:00:00.000Z', endsAt: '2027-01-08T05:00:00.000Z', roomId: 'a' };

  it('บอกว่ามีสอบ เปลี่ยน หรือยกเลิก', () => {
    expect(examChange(null, exam)).toBe('new');
    expect(examChange(exam, null)).toBe('cancelled');
    expect(examChange(exam, { ...exam, roomId: 'b' })).toBe('moved');
    expect(examChange(exam, { ...exam, startsAt: '2027-01-09T02:00:00.000Z' })).toBe('moved');
    expect(examChange(exam, { ...exam, endsAt: '2027-01-08T04:00:00.000Z' })).toBe('moved');
  });

  it('เพิ่มแล้วลบ หรือแก้กลับก่อนส่ง ไม่มีอะไรให้บอก', () => {
    expect(examChange(null, null)).toBeNull();
    expect(examChange(exam, { ...exam })).toBeNull();
    // ฐานข้อมูลเขียนเวลาเดียวกันคนละแบบ
    expect(examChange(exam, { ...exam, startsAt: '2027-01-08T09:00:00+07:00' })).toBeNull();
  });
});
