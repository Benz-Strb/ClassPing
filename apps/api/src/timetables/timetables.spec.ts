import { timetableExpiry } from './saved-timetable.js';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  extractTimetable,
  type TimetableRow,
} from './timetable-draft.js';
import { AutoEnrollService } from './auto-enroll.service.js';
import { matchTimetableRow } from './timetable-match.js';
import { TimetablesService } from './timetables.service.js';
import { signTimetableIdentity } from './timetable-identity.js';
import type { AppConfig } from '../config/config.js';
import type { MatchCourse, TimetablesRepo } from './timetables.repo.js';
import { FAR_PHOTO, type LeaveOcrClient } from '../leave/leave-ocr.client.js';
import type { CoursesService } from '../courses/courses.service.js';
import type { SchedulesService } from '../schedules/schedules.service.js';
import type { RoomsRepo } from '../rooms/rooms.repo.js';
import type { RosterRepo } from '../courses/roster.repo.js';
import type { AppUser } from '../users/users.service.js';

const row: TimetableRow = {
  courseCode: 'CE360',
  courseName: 'Software',
  section: '001',
  teacherName: 'อ. สมชาย ใจดี',
  weekday: 1,
  startTime: '09:00',
  endTime: '12:00',
  roomName: '101',
};
const course: MatchCourse = {
  id: 'course-1',
  code: 'CE360',
  name: 'Software',
  section: '001',
  teacherName: 'สมชาย ใจดี',
  schedules: [{ weekday: 1, startTime: '09:00', endTime: '12:00' }],
};
const { schedules: _slots, ...publicCourse } = course;
const student = {
  id: 'student-1',
  studentId: '65000001', fullName: 'นายสมชาย ใจดี',
  role: 'student',
} as AppUser;
const identity = { studentId: student.studentId!, fullName: student.fullName! };
// หลักฐานจากเอกสารที่มีวิชา CE360 กลุ่ม 001
const ownershipProof = signTimetableIdentity(student.id, identity, '2099-01-01T00:00:00Z', 'test-secret', [{ code: 'CE360', section: '001', teachers: ['อ. สมชาย ใจดี'] }]);
const teacher = { id: 'teacher-1', role: 'teacher' } as AppUser;

describe('timetable extraction', () => {
  it('handles many unclosed table rows quickly', () => {
    const started = Date.now();
    extractTimetable([{ text: '<tr>'.repeat(50_000) }]);
    extractTimetable([{ text: '<tr '.repeat(50_000) }]);
    extractTimetable([{ text: '<'.repeat(200_000) }]);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('reads weekly cells separately and skips student numbers, hour headings and clipped rooms', () => {
    const { rows, warnings } = extractTimetable([{ text: `นายสมชาย ใจดี เลขทะเบียน 65000001
วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี
<table><tr><td>08:00 - 9.00</td><td>09:00 - 10:00</td></tr>
<tr><td>จ.</td><td></td><td>CE360 (511) R.5...<br/>เทคโนโลยีบล็อกเช...<br/>09:00 - 10:30<br/>ดร.สมชาย ใจดี</td></tr>
<tr><td>พฤ.</td><td>CE498 (315) (ออนไลน์)<br>โครงงาน 1<br>09:00 - 12:00<br>อ.สมชาย ใจดี</td>
<td>IG342 (501) R.61102<br>พัฒนาแอป 1<br>13:00 - 16:00<br>อ.สมชาย ใจดี</td></tr></table>` }]);
    expect(rows).toEqual([
      { ...row, courseName: 'เทคโนโลยีบล็อกเช...', section: '511', roomName: '', teacherName: 'ดร.สมชาย ใจดี', endTime: '10:30' },
      { ...row, courseCode: 'CE498', courseName: 'โครงงาน 1', section: '315', weekday: 4, roomName: 'ออนไลน์', teacherName: 'อ.สมชาย ใจดี' },
      { ...row, courseCode: 'IG342', courseName: 'พัฒนาแอป 1', section: '501', weekday: 4, roomName: '61102', teacherName: 'อ.สมชาย ใจดี', startTime: '13:00', endTime: '16:00' },
    ]);
    expect(warnings[0]).toContain('เลขห้อง');
  });

  it('keeps registration report columns aligned through the final row and ignores the footer', () => {
    const { rows } = extractTimetable([{ text: `เลขทะเบียน : 65000001 นายสมชาย ใจดี
<table><tr><td>No.</td><td>รหัสวิชา</td><td>ชื่อวิชา</td><td>กลุ่มเรียน</td><td>ห้องเรียน/ วันเวลาเรียน</td><td>รหัส Class room</td><td>อาจารย์ผู้สอน</td></tr>
<tr><td>1</td><td>CE498</td><td>โครงงาน 1</td><td>315</td><td>พฤ. 09:00-12:00<br/>(ออนไลน์)</td><td></td><td>อ.สมชาย ใจดี</td></tr></table>
รายวิชาที่ลงทะเบียนทั้งหมด 1 รายวิชา
หมายเหตุ : ทดสอบ` }]);
    expect(rows).toEqual([{ ...row, courseCode: 'CE498', courseName: 'โครงงาน 1', section: '315', weekday: 4, roomName: 'ออนไลน์', teacherName: 'อ.สมชาย ใจดี' }]);
  });

  it('extracts all seven fields and both CE360 meetings from the DPU registration report', () => {
    const text = readFileSync(new URL('./fixtures/dpu-registration.txt', import.meta.url), 'utf8');
    const draft = extractTimetable(text.split('\n').map(text => ({ text })));
    expect(draft.rows).toEqual([
      { courseCode: 'LW391', courseName: 'กฎหมายและจรรยาบรรณทางวิชาชีพเทคโนโลยีสารสนเทศ', section: '001', teacherName: 'ดร.จิรวุฒิ ลิปิพันธ์', weekday: 2, startTime: '13:30', endTime: '16:30', roomName: '51106' },
      ...[1, 2].map(weekday => ({ courseCode: 'CE360', courseName: 'เทคโนโลยีบล็อกเชน', section: '511', teacherName: 'ดร.เด่นเดช รักษ์รัตนตรัย', weekday, startTime: '09:00', endTime: '10:30', roomName: '51106' })),
      { courseCode: 'CE452', courseName: 'ความมั่นคงในเครือข่ายคอมพิวเตอร์', section: '511', teacherName: 'ผศ.ดร.ชัยพร เขมะภาตะพันธ์', weekday: 3, startTime: '09:00', endTime: '12:00', roomName: '51103' },
      { courseCode: 'IG342', courseName: 'การพัฒนาแอปพลิเคชันบนอุปกรณ์เคลื่อนที่ 1', section: '501', teacherName: 'อ.ณพล ศิริภิบาล', weekday: 5, startTime: '09:00', endTime: '12:00', roomName: '61102' },
      { courseCode: 'CE498', courseName: 'โครงงานวิศวกรรมคอมพิวเตอร์ 1', section: '315', teacherName: 'อ.ศุภดา สุทธา', weekday: 4, startTime: '09:00', endTime: '12:00', roomName: 'ออนไลน์' },
    ]);
  });
  it('reads multiple meetings from the combined day/time/room column in OCR tables', () => {
    const draft = extractTimetable([{ text: '<table><tr><th>รหัสวิชา</th><th>ชื่อวิชา</th><th>กลุ่มเรียน</th><th>ห้องเรียน/วันเวลาเรียน</th><th>อาจารย์ผู้สอน</th></tr><tr><td>CE360</td><td>เทคโนโลยีบล็อกเชน</td><td>511</td><td>จ. 09:00-10:30 ห้อง 51106<br>อ. 09:00-10:30 ห้อง 51106</td><td>ดร.เด่นเดช รักษ์รัตนตรัย</td></tr></table>' }]);
    expect(draft.rows).toHaveLength(2);
    expect(draft.rows.map(row => row.weekday)).toEqual([1, 2]);
    expect(draft.rows.every(row => row.roomName === '51106' && row.section === '511' && row.teacherName === 'ดร.เด่นเดช รักษ์รัตนตรัย')).toBe(true);
  });
  it('reads all seven fields from labeled multiline OCR with numeric course codes', () => {
    const draft = extractTimetable([
      { text: 'รหัสวิชา: 01234567' },
      { text: 'ชื่อวิชา: การพัฒนาโปรแกรม กลุ่มเรียน: 001' },
      { text: 'ห้องเรียน: อาคาร 1 ห้อง 101 วัน: จันทร์ เวลาเรียน: 09.00–12.00' },
      { text: 'อาจารย์ผู้สอน: ผศ. ดร. สมชาย ใจดี' },
    ]);
    expect(draft.rows).toEqual([{
      ...row, courseCode: '01234567', courseName: 'การพัฒนาโปรแกรม',
      roomName: 'อาคาร 1 ห้อง 101', teacherName: 'ผศ. ดร. สมชาย ใจดี',
    }]);
  });
  it('reads Thai Markdown tables and preserves instructor, section and times', () => {
    const draft = extractTimetable([
      { text: '| รหัสวิชา | ชื่อวิชา | กลุ่ม | อาจารย์ | วัน | เวลา | ห้อง |' },
      { text: '| --- | --- | --- | --- | --- | --- | --- |' },
      {
        text: '| CE360 | Software | 001 | สมชาย ใจดี | จันทร์ | 09.00–12.00 | 101 |',
      },
    ]);
    expect(draft.rows).toEqual([{ ...row, teacherName: 'สมชาย ใจดี' }]);
  });
  it('reads HTML tables produced by OCR', () => {
    const draft = extractTimetable([
      {
        text: '<table><tr><th>รหัสวิชา</th><th>วัน</th><th>เวลา</th><th>ผู้สอน</th></tr><tr><td>CE360</td><td>อังคาร</td><td>13:00-16:00</td><td>สมชาย ใจดี</td></tr></table>',
      },
    ]);
    expect(draft.rows[0]).toMatchObject({
      courseCode: 'CE360',
      weekday: 2,
      startTime: '13:00',
      teacherName: 'สมชาย ใจดี',
    });
  });
  it('reads multiline plain text without inventing missing data', () => {
    const draft = extractTimetable([
      { text: 'CE360 กลุ่ม 001 วันจันทร์ 09:00-12:00' },
      { text: 'อาจารย์ สมชาย ใจดี ห้อง 101' },
      { text: 'MA101 วันอังคาร 13:00-15:00' },
    ]);
    expect(draft.rows[0]).toEqual({
      ...row,
      teacherName: 'สมชาย ใจดี',
      courseName: '',
    });
    expect(draft.rows[1]).toMatchObject({
      teacherName: '',
      section: '',
      roomName: '',
      weekday: 2,
    });
  });
  it('returns an empty review draft for unreadable content', () => {
    expect(extractTimetable([{ text: 'ตารางเรียน ภาคการศึกษา' }]).rows).toEqual(
      [],
    );
  });
});

describe('student timetable matching', () => {
  it('normalizes spaces, case and leading zeroes and selects the correct section', () => {
    const other = { ...course, id: 'other', section: '002' };
    expect(matchTimetableRow({ ...row, courseCode: 'ce 360', section: '1' }, [other, course]).course).toEqual(publicCourse);
  });
  it.each([
    { section: '002' }, { courseCode: 'CE361' }, { section: '' }, { courseCode: ' ' },
    { weekday: 2 }, { startTime: '10:00' }, { endTime: '13:00' }, { weekday: null }, { startTime: '' },
  ])('rejects missing or mismatched keys: %j', patch => {
    expect(matchTimetableRow({ ...row, ...patch }, [course]).status).toBe('unmatched');
  });
  it('does not need the teacher name or room to match', () => {
    expect(matchTimetableRow(row, [course], ['ดร.ใครก็ได้']).status).toBe('matched');
    expect(matchTimetableRow(row, [course]).status).toBe('matched');
  });
  it('does not enroll into a course that has no schedule yet', () => {
    expect(matchTimetableRow(row, [{ ...course, schedules: [] }]).status).toBe('unmatched');
  });
  it('does not choose between duplicate code and section pairs', () => {
    expect(matchTimetableRow(row, [course, { ...course, id: 'other' }]).status).toBe('ambiguous');
  });
  it('ใช้ชื่ออาจารย์เลือกเมื่อมีวิชาซ้ำกัน ไม่สนคำนำหน้า', () => {
    const other = { ...course, id: 'other', teacherName: 'สมหญิง ดีใจ' };
    expect(matchTimetableRow(row, [other, course], ['อ. สมชาย ใจดี']).course?.id).toBe(course.id);
    for (const teacherName of ['ผศ.ดร.สมหญิง  ดีใจ', 'นางสาวสมหญิง ดีใจ', 'อาจารย์ ดร. สมหญิง ดีใจ', 'อ.คนอื่น มาด้วย / อ.สมหญิง ดีใจ'])
      expect(matchTimetableRow(row, [other, course], [teacherName]).course?.id, teacherName).toBe('other');
  });
  it.each(['', 'อ.คนอื่น มาสอน', 'สมหญิง'])('ชื่ออาจารย์ไม่ช่วยให้ชัด (%j) ไม่เดาให้', teacherName => {
    const other = { ...course, id: 'other', teacherName: 'สมหญิง ดีใจ' };
    expect(matchTimetableRow(row, [other, course], [teacherName]).status).toBe('ambiguous');
  });
  it('ชื่ออาจารย์ที่ติดมากับแถวไม่มีผล ใช้เฉพาะชื่อจากเอกสาร', () => {
    const other = { ...course, id: 'other', teacherName: 'สมหญิง ดีใจ' };
    expect(matchTimetableRow({ ...row, teacherName: 'สมหญิง ดีใจ' } as typeof row, [other, course]).status).toBe('ambiguous');
  });
});

describe('timetable import and enrollment', () => {
  const ocr = { readTimetableDocument: vi.fn() };
  const courses = { getOwned: vi.fn(), listFor: vi.fn(), create: vi.fn() };
  const schedules = { sync: vi.fn(), list: vi.fn(), create: vi.fn() };
  const rooms = { list: vi.fn() };
  const repo = { clearSchedules: vi.fn(), teachingRows: vi.fn(), candidates: vi.fn(), saved: vi.fn(), reset: vi.fn(), save: vi.fn(), courseCodes: vi.fn(), savedWith: vi.fn() };
  const roster = { listCodes: vi.fn(), addCodes: vi.fn(), courseIdsOf: vi.fn(), removedCourseIds: vi.fn(), removedCodes: vi.fn() };
  const config = { supabaseServiceRoleKey: 'test-secret' } as AppConfig;
  const service = new TimetablesService(
    ocr as unknown as LeaveOcrClient,
    courses as unknown as CoursesService,
    schedules as unknown as SchedulesService,
    rooms as unknown as RoomsRepo,
    repo as unknown as TimetablesRepo,
    new AutoEnrollService(repo as unknown as TimetablesRepo, roster as unknown as RosterRepo, config),
    config,
  );
  beforeEach(() => {
    vi.resetAllMocks();
    repo.candidates.mockResolvedValue([course]);
    roster.listCodes.mockResolvedValue([]);
    roster.addCodes.mockResolvedValue(undefined);
    roster.courseIdsOf.mockResolvedValue([]);
    roster.removedCourseIds.mockResolvedValue([]);
    roster.removedCodes.mockResolvedValue([]);
    repo.courseCodes.mockResolvedValue([course.code]);
    repo.savedWith.mockResolvedValue([]);
    courses.getOwned.mockResolvedValue({
      id: course.id,
      code: course.code,
      section: course.section,
    });
    rooms.list.mockResolvedValue([{ id: 'room-1', name: '101' }]);
    schedules.list.mockResolvedValue([]);
    schedules.create.mockResolvedValue({
      ...row,
      id: 'schedule-1',
      roomId: 'room-1',
    });
  });
  it('resets only owned schedules and syncs each affected course once', async () => {
    await expect(service.resetTeaching(student)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(repo.clearSchedules).not.toHaveBeenCalled();
    courses.listFor.mockResolvedValue([course]);
    repo.clearSchedules.mockResolvedValue([course.id, course.id]);
    expect(await service.resetTeaching(teacher)).toEqual({ removed: 2 });
    expect(courses.listFor).toHaveBeenCalledWith(teacher);
    expect(repo.clearSchedules).toHaveBeenCalledExactlyOnceWith([course.id]);
    expect(schedules.sync).toHaveBeenCalledExactlyOnceWith(course.id);
  });
  it('loads the authenticated teacher’s weekly schedule only', async () => {
    await expect(service.teachingRows(student)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    repo.teachingRows.mockResolvedValue([row]);
    const result = await service.teachingRows({ ...teacher, fullName: 'อ.ทดสอบ' });
    expect(repo.teachingRows).toHaveBeenCalledExactlyOnceWith(teacher.id);
    expect(result).toEqual([{ ...row, teacherName: 'อ.ทดสอบ' }]);
  });
  it('reads teacher files without an existing course or a student identity', async () => {
    const buffer = Buffer.from('%PDF-test');
    const file = { buffer, size: buffer.length, mimetype: 'application/pdf' };
    await expect(service.previewTeaching(student, file)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service.importTeaching(student, { rows: [row] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(ocr.readTimetableDocument).not.toHaveBeenCalled();
    ocr.readTimetableDocument.mockResolvedValue({ lines: [{ text: 'CE360 กลุ่ม 001 วันจันทร์ 09:00-12:00' }] });
    const preview = await service.previewTeaching(teacher, file);
    expect(preview.rows[0]).toMatchObject({ courseCode: 'CE360', section: '001' });
    expect(preview).not.toHaveProperty('ocrText');
    expect(courses.create).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });
  it('creates one course per code and group, reuses owned courses and preserves input order', async () => {
    const other = { ...course, id: 'other', section: '002' };
    courses.listFor.mockResolvedValue([other]);
    courses.create.mockResolvedValue(course);
    courses.getOwned.mockImplementation(async (_, id) => id === other.id ? other : course);
    schedules.list.mockImplementation(async () => []);
    const { results } = await service.importTeaching(teacher, { teacherId: 'forged', rows: [
      row, { ...row, section: '2' }, { ...row, courseCode: 'ce 360', weekday: 2 },
    ] });
    expect(courses.listFor).toHaveBeenCalledWith(teacher);
    expect(courses.create).toHaveBeenCalledExactlyOnceWith(teacher, { code: row.courseCode, section: row.section, name: row.courseName });
    expect(results.map(r => r.courseId)).toEqual([course.id, other.id, course.id]);
    expect(schedules.create).toHaveBeenCalledTimes(3);
  });
  it('reuses a course on retry and skips duplicate meetings', async () => {
    courses.listFor.mockResolvedValueOnce([]).mockResolvedValue([course]);
    courses.create.mockResolvedValue(course);
    const missing = await service.importTeaching(teacher, { rows: [{ ...row, roomName: '' }] });
    expect(missing.results[0]).toMatchObject({ status: 'failed', courseId: course.id });
    const retry = await service.importTeaching(teacher, { rows: [row, row] });
    expect(retry.results.map(r => r.status)).toEqual(['imported', 'existing']);
    expect(courses.create).toHaveBeenCalledTimes(1);
    expect(schedules.create).toHaveBeenCalledTimes(1);
  });
  it('ระบบพังระหว่างบันทึก ไม่เอาข้อความของระบบไปโชว์เป็นผลของแถว', async () => {
    const broken = new TypeError('x is undefined');
    courses.listFor.mockResolvedValue([course]);
    schedules.create.mockRejectedValue(broken);
    await expect(service.importTeaching(teacher, { rows: [row] })).rejects.toBe(broken);
    courses.listFor.mockResolvedValue([]);
    courses.create.mockRejectedValue(broken);
    await expect(service.importTeaching(teacher, { rows: [row] })).rejects.toBe(broken);
    roster.addCodes.mockRejectedValue(broken);
    await expect(service.enroll(student, { ownershipProof, rows: [row] })).rejects.toBe(broken);
  });
  it('does not guess when multiple owned courses match or OCR names conflict', async () => {
    courses.listFor.mockResolvedValue([course, { ...course, id: 'another' }]);
    const other = { ...row, section: '002' };
    const { results } = await service.importTeaching(teacher, { rows: [row, other, { ...other, courseName: 'Different' }] });
    expect(results.every(r => r.status === 'failed')).toBe(true);
    expect(courses.create).not.toHaveBeenCalled();
    expect(schedules.create).not.toHaveBeenCalled();
  });

  it('resets only the signed-in student’s upload and leaves enrollments alone', async () => {
    await expect(service.reset(teacher)).rejects.toMatchObject({ code: 'STUDENT_REQUIRED' });
    await expect(service.reset(student)).resolves.toEqual({ reset: true });
    expect(repo.reset).toHaveBeenCalledExactlyOnceWith(student.id);
    expect(roster.addCodes).not.toHaveBeenCalled();
  });

  it('saves reviewed rows against the authenticated user even without a course match', async () => {
    repo.save.mockImplementation(async (_id, value) => value);
    repo.candidates.mockResolvedValue([]);
    const { results, ...saved } = await service.save(student, { ownershipProof,
      rows: [row], userId: 'another-user', expiresAt: '2099-01-01',
    });
    expect(repo.save).toHaveBeenCalledWith(student.id, saved);
    expect(saved.rows).toEqual([row]);
    expect(saved.expiresAt).toBe(timetableExpiry(new Date(saved.savedAt)));
    expect(results.map(r => r.status)).toEqual(['unmatched']);
    expect(roster.addCodes).not.toHaveBeenCalled();
  });
  it('does not return an expired saved timetable', async () => {
    repo.saved.mockResolvedValue({ identity, ownershipProof, rows: [row], savedAt: '2019-01-01', expiresAt: '2020-01-01' });
    expect(await service.saved(student)).toBeNull();
  });
  it('ใบยืนยันหมดอายุแล้วแต่ตารางที่บันทึกไว้ยังไม่หมด เปิดดูได้และได้ใบยืนยันใหม่', async () => {
    const old = signTimetableIdentity(student.id, identity, '2020-01-01T00:00:00Z', 'test-secret', [{ code: 'CE360', section: '001' }]);
    repo.saved.mockResolvedValue({ identity, ownershipProof: old, rows: [row], savedAt: new Date().toISOString(), expiresAt: '2099-01-01T00:00:00Z' });
    const saved = await service.saved(student);
    expect(saved).toMatchObject({ rows: [row], identity, expiresAt: '2099-01-01T00:00:00Z' });
    // ใบเก่าใช้เข้าวิชาไม่ได้แล้ว ใบใหม่ใช้ได้
    await expect(service.enroll(student, { ownershipProof: old, rows: [row] })).rejects.toMatchObject({ code: 'TIMETABLE_VERIFICATION_REQUIRED' });
    expect((await service.enroll(student, { ownershipProof: saved!.ownershipProof, rows: [row] })).results).toHaveLength(1);
  });
  it('อ่านวันจากช่องวันของตาราง แม้เขียนย่อ', () => {
    const table = (day: string) => extractTimetable([{ text: `<table><tr><th>รหัสวิชา</th><th>ชื่อวิชา</th><th>วัน</th><th>เวลา</th></tr><tr><td>CE360</td><td>Software</td><td>${day}</td><td>09:00-12:00</td></tr></table>` }]).rows[0];
    expect([table('จ.').weekday, table('พฤหัสบดี').weekday, table('-').weekday]).toEqual([1, 4, null]);
  });
  it('keeps the original expiry when reviewed rows are saved', async () => {
    repo.save.mockImplementation(async (_id, value) => value);
    const expiresAt = new Date(Date.now() + 86400000).toISOString();
    const proof = signTimetableIdentity(student.id, identity, expiresAt, 'test-secret', [{ code: 'CE360', section: '001' }]);
    const saved = await service.save(student, { rows: [row], ownershipProof: proof });
    expect(saved.expiresAt).toBe(expiresAt);
  });
  it('does not restore another owner or tampered saved proof', async () => {
    repo.saved.mockResolvedValue({ identity, rows: [row], ownershipProof: 'forged', savedAt: new Date().toISOString(), expiresAt: '2099-01-01' });
    await expect(service.saved(student)).rejects.toMatchObject({ code: 'TIMETABLE_VERIFICATION_REQUIRED' });
  });
  it('automatically persists uploaded rows, including incomplete OCR fields', async () => {
    ocr.readTimetableDocument.mockResolvedValue({ lines: [
      { text: 'เลขทะเบียน : 65000001 นายสมชาย ใจดี' },
      { text: '<table><tr><th>รหัสวิชา</th><th>ชื่อวิชา</th><th>กลุ่มเรียน</th><th>ห้องเรียน/วันเวลาเรียน</th><th>อาจารย์ผู้สอน</th></tr><tr><td>CE360</td><td>Software</td><td>001</td><td>จ. 09:00-12:00 ห้อง 101</td><td></td></tr></table>' },
    ] });
    repo.save.mockImplementation(async (_id, value) => value);
    const buffer = Buffer.from('%PDF-test');
    const draft = await service.preview(student, { buffer, size: buffer.length, mimetype: 'application/pdf' });
    expect(draft.rows.length).toBeGreaterThan(0);
    expect(repo.save).toHaveBeenCalledWith(student.id, expect.objectContaining({ rows: draft.rows, expiresAt: timetableExpiry(new Date(draft.savedTimetable!.savedAt)) }));
    expect(draft.savedTimetable?.rows).toEqual(draft.rows);
    expect(draft.saveError).toBeNull();
    roster.addCodes.mockClear();
    repo.save.mockRejectedValue(new Error('database unavailable'));
    const failed = await service.preview(student, { buffer, size: buffer.length, mimetype: 'application/pdf' });
    expect(failed.rows).toEqual(draft.rows);
    expect(failed.savedTimetable).toBeNull();
    expect(failed.saveError).toBeTruthy();
    expect(roster.addCodes).not.toHaveBeenCalled();
  });
  it('loads only the authenticated user timetable', async () => {
    repo.saved.mockResolvedValue(null);
    expect(await service.saved(student)).toBeNull();
    expect(repo.saved).toHaveBeenCalledWith(student.id);
  });
  it.each([{ courseName: '' }, { weekday: null }, { startTime: '25:00' }, { endTime: '08:00' }])('rejects incomplete reviewed rows: %j', async patch => {
    await expect(service.save(student, { ownershipProof, rows: [{ ...row, ...patch }] })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(repo.save).not.toHaveBeenCalled();
  });
  it('rejects non-students before reading or saving personal timetables', async () => {
    await expect(service.saved(teacher)).rejects.toMatchObject({ code: 'STUDENT_REQUIRED' });
    await expect(service.save(teacher, { rows: [row] })).rejects.toMatchObject({ code: 'STUDENT_REQUIRED' });
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.saved).not.toHaveBeenCalled();
  });
  it('keeps reviewed rows retryable when persistence fails', async () => {
    repo.save.mockRejectedValue(new Error('database unavailable'));
    await expect(service.save(student, { ownershipProof, rows: [row] })).rejects.toThrow('database unavailable');
  });
  it('uses only the authenticated student code and rechecks submitted course ids', async () => {
    const result = await service.enroll(student, { ownershipProof,
      rows: [{ ...row, courseId: 'forged-course' }],
      studentCode: 'someone-else',
    });
    expect(result.results[0].status).toBe('enrolled');
    expect(roster.addCodes).toHaveBeenCalledWith(course.id, [
      student.studentId,
    ]);
  });
  it('does not enroll courses that were not in the uploaded document', async () => {
    const other = { ...course, id: 'course-2', code: 'CE452' };
    repo.candidates.mockResolvedValue([course, other]);
    const result = await service.enroll(student, { ownershipProof,
      rows: [{ ...row, courseCode: 'CE452' }],
    });
    expect(result.results[0]).toMatchObject({ status: 'failed' });
    expect(roster.addCodes).not.toHaveBeenCalled();
  });
  it('rejects older proofs without document courses until the timetable is uploaded again', async () => {
    const old = signTimetableIdentity(student.id, identity, '2099-01-01T00:00:00Z', 'test-secret');
    const result = await service.enroll(student, { ownershipProof: old, rows: [row] });
    expect(result.results[0]).toMatchObject({ status: 'failed' });
    expect(roster.addCodes).not.toHaveBeenCalled();
  });
  it('keeps the document courses when saving edited rows', async () => {
    repo.save.mockImplementation(async (_id, value) => value);
    const saved = await service.save(student, { ownershipProof, rows: [{ ...row, courseCode: 'CE452' }] });
    repo.candidates.mockResolvedValue([course, { ...course, id: 'course-2', code: 'CE452' }]);
    const result = await service.enroll(student, { ownershipProof: saved.ownershipProof,
      rows: [{ ...row, courseCode: 'CE452' }, row],
    });
    expect(result.results.map((r) => r.status)).toEqual(['failed', 'enrolled']);
    expect(roster.addCodes).toHaveBeenCalledTimes(1);
  });
  it('needs day and time besides code and section, but ignores teacher name and room', async () => {
    const keys = { courseCode: 'CE360', section: '1' };
    const slot = { weekday: 1, startTime: '09:00', endTime: '12:00' };
    const result = await service.enroll(student, { ownershipProof, rows: [
      { ...keys, ...slot, courseName: '', teacherName: 'คนอื่น', roomName: '' },
      { ...keys, weekday: null, startTime: '', endTime: '' },
    ] });
    expect(result.results.map(r => r.status)).toEqual(['enrolled', 'unmatched']);
    await expect(service.enroll(student, { ownershipProof, rows: [keys] })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    const wrongTime = await service.enroll(student, { ownershipProof, rows: [{ ...keys, ...slot, weekday: 3 }] });
    expect(wrongTime.results[0].status).toBe('unmatched');
  });
  it('does not enroll unmatched or ambiguous rows', async () => {
    repo.candidates.mockResolvedValue([course, { ...course, id: 'other' }]);
    const result = await service.enroll(student, { ownershipProof, rows: [row, { ...row, section: '002' }] });
    expect(result.results.map(r => r.status)).toEqual(['ambiguous', 'unmatched']);
    expect(roster.addCodes).not.toHaveBeenCalled();
  });
  it('handles duplicate rows and previously enrolled students without duplicate inserts', async () => {
    await service.enroll(student, { ownershipProof, rows: [row, row] });
    expect(roster.addCodes).toHaveBeenCalledTimes(1);
    roster.courseIdsOf.mockResolvedValue([course.id]);
    roster.addCodes.mockClear();
    expect(
      (await service.enroll(student, { ownershipProof, rows: [row] })).results[0].status,
    ).toBe('existing');
    expect(roster.addCodes).not.toHaveBeenCalled();
  });
  it('does not enroll when the section has changed since the upload', async () => {
    repo.candidates.mockResolvedValue([{ ...course, section: '002' }]);
    expect(
      (await service.enroll(student, { ownershipProof, rows: [row] })).results[0].status,
    ).toBe('unmatched');
    expect(roster.addCodes).not.toHaveBeenCalled();
  });
  const upload = async (teacherName = '') => {
    ocr.readTimetableDocument.mockResolvedValue({ lines: [
      { text: 'เลขทะเบียน : 65000001 นายสมชาย ใจดี' },
      { text: `<table><tr><th>รหัสวิชา</th><th>ชื่อวิชา</th><th>กลุ่มเรียน</th><th>ห้องเรียน/วันเวลาเรียน</th><th>อาจารย์ผู้สอน</th></tr><tr><td>CE360</td><td>Software</td><td>001</td><td>จ. 09:00-12:00 ห้อง 101</td><td>${teacherName}</td></tr></table>` },
    ] });
    const buffer = Buffer.from('%PDF-test');
    return service.preview(student, { buffer, size: buffer.length, mimetype: 'application/pdf' });
  };
  it('อัปโหลดแล้วเข้าวิชาที่ตรงกันให้เลย', async () => {
    repo.save.mockImplementation(async (_id, value) => value);
    const draft = await upload();
    expect(roster.addCodes).toHaveBeenCalledExactlyOnceWith(course.id, [student.studentId]);
    expect(draft.results).toEqual([{ index: 0, courseId: course.id, status: 'enrolled', message: 'เข้าร่วมรายวิชาแล้ว' }]);
  });
  it('เข้าวิชาไม่สำเร็จ ตารางที่อ่านได้ต้องยังบันทึกอยู่', async () => {
    repo.save.mockImplementation(async (_id, value) => value);
    repo.candidates.mockRejectedValue(new Error('database unavailable'));
    const draft = await upload();
    expect(draft.savedTimetable?.rows).toEqual(draft.rows);
    expect(draft.saveError).toBeNull();
    expect(draft.results).toEqual([]);
  });
  it('แก้ตารางแล้วบันทึก เข้าวิชาที่เพิ่งตรงกันให้ด้วย', async () => {
    repo.save.mockImplementation(async (_id, value) => value);
    const saved = await service.save(student, { ownershipProof, rows: [row] });
    expect(roster.addCodes).toHaveBeenCalledExactlyOnceWith(course.id, [student.studentId]);
    expect(saved.results.map(r => r.status)).toEqual(['enrolled']);
  });
  describe('มีสองวิชาที่รหัส กลุ่ม วัน และเวลาตรงกันหมด', () => {
    const edited = { ...row, teacherName: 'สมหญิง ดีใจ' };
    beforeEach(() => {
      repo.save.mockImplementation(async (_id, value) => value);
      repo.candidates.mockResolvedValue([{ ...course, id: 'someone-else', teacherName: 'สมหญิง ดีใจ' }, course]);
    });
    it.each(['save', 'enroll'] as const)('แก้ชื่ออาจารย์เองแล้วยังเข้าวิชาตามเอกสาร (%s)', async (method) => {
      expect((await service[method](student, { ownershipProof, rows: [edited] })).results[0].status).toBe('enrolled');
      expect(roster.addCodes).toHaveBeenCalledExactlyOnceWith(course.id, [student.studentId]);
    });
    it('อ่านชื่ออาจารย์จากเอกสารไม่ได้ ไม่เดาให้แม้พิมพ์ชื่อมาเอง', async () => {
      const unnamed = signTimetableIdentity(student.id, identity, '2099-01-01T00:00:00Z', 'test-secret', [{ code: 'CE360', section: '001' }]);
      expect((await service.enroll(student, { ownershipProof: unnamed, rows: [edited] })).results[0].status).toBe('ambiguous');
      expect(roster.addCodes).not.toHaveBeenCalled();
    });
    it('อัปโหลดแล้วใช้ชื่ออาจารย์ที่อ่านได้จากเอกสาร', async () => {
      const draft = await upload('ดร.สมชาย ใจดี');
      expect(draft.results.map(r => r.courseId)).toEqual([course.id]);
    });
  });
  it('วิชาที่เรียนสองวันต่อสัปดาห์ บอกว่าเข้าร่วมแล้วเหมือนกันทั้งสองคาบ', async () => {
    const { results } = await service.enroll(student, { ownershipProof, rows: [row, { ...row, roomName: 'อีกห้อง' }] });
    expect(results.map(r => r.message)).toEqual(['เข้าร่วมรายวิชาแล้ว', 'เข้าร่วมรายวิชาแล้ว']);
    expect(roster.addCodes).toHaveBeenCalledOnce();
  });
  it('อาจารย์เอาออกแล้ว นักศึกษาเข้าเองไม่ได้', async () => {
    roster.removedCourseIds.mockResolvedValue([course.id]);
    const { results } = await service.enroll(student, { ownershipProof, rows: [row] });
    expect(results).toEqual([{ index: 0, status: 'removed', message: 'อาจารย์เอาชื่อออกจากวิชานี้แล้ว ติดต่ออาจารย์ให้เพิ่มชื่อ' }]);
    expect(roster.addCodes).not.toHaveBeenCalled();
    // อาจารย์เพิ่มกลับแล้ว ประวัติที่เคยเอาออกไม่มีผล
    roster.courseIdsOf.mockResolvedValue([course.id]);
    expect((await service.enroll(student, { ownershipProof, rows: [row] })).results[0].status).toBe('existing');
  });
  describe('อาจารย์บันทึกตารางทีหลังนักศึกษา', () => {
    const saved = (patch = {}) => ({ userId: student.id, studentCode: student.studentId!, rows: [row], ownershipProof, ...patch });
    beforeEach(() => {
      courses.listFor.mockResolvedValue([course]);
    });
    it('ดึงนักศึกษาที่ตารางตรงกันเข้ามา และบอกจำนวน', async () => {
      repo.savedWith.mockResolvedValue([saved()]);
      const result = await service.importTeaching(teacher, { rows: [row] });
      expect(repo.savedWith).toHaveBeenCalledExactlyOnceWith(['CE360']);
      expect(roster.addCodes).toHaveBeenCalledExactlyOnceWith(course.id, [student.studentId]);
      expect(result.joined).toBe(1);
    });
    it('อัปโหลดเข้าวิชาเดียวก็ดึงเหมือนกัน', async () => {
      repo.savedWith.mockResolvedValue([saved()]);
      expect((await service.importCourse(teacher, course.id, { rows: [row] })).joined).toBe(1);
    });
    it('หลายวิชาถามฐานข้อมูลครั้งเดียว', async () => {
      const other = { ...course, id: 'other', section: '002' };
      courses.listFor.mockResolvedValue([course, other]);
      courses.getOwned.mockImplementation(async (_, id) => id === other.id ? other : course);
      schedules.list.mockImplementation(async () => []);
      await service.importTeaching(teacher, { rows: [row, { ...row, section: '002', weekday: 2 }] });
      expect(repo.savedWith).toHaveBeenCalledTimes(1);
    });
    it.each([
      ['เวลาไม่ตรง', { rows: [{ ...row, startTime: '13:00', endTime: '16:00' }] }],
      ['ใบยืนยันเจ้าของปลอม', { ownershipProof: 'forged' }],
      ['ใบยืนยันเป็นของคนอื่น', { userId: 'student-2' }],
      ['เพิ่มวิชาเองทีหลัง ไม่อยู่ในเอกสาร', { ownershipProof: signTimetableIdentity(student.id, identity, null, 'test-secret', [{ code: 'CE999', section: '001' }]) }],
    ])('ไม่ดึงเมื่อ%s', async (_, patch) => {
      repo.savedWith.mockResolvedValue([saved(patch)]);
      expect((await service.importTeaching(teacher, { rows: [row] })).joined).toBe(0);
      expect(roster.addCodes).not.toHaveBeenCalled();
    });
    it('ไม่ดึงคนที่อาจารย์เอาออกแล้ว และไม่นับคนที่อยู่แล้ว', async () => {
      repo.savedWith.mockResolvedValue([saved()]);
      roster.removedCodes.mockResolvedValue([student.studentId]);
      expect((await service.importTeaching(teacher, { rows: [row] })).joined).toBe(0);
      roster.removedCodes.mockResolvedValue([]);
      roster.listCodes.mockResolvedValue([student.studentId]);
      expect((await service.importTeaching(teacher, { rows: [row] })).joined).toBe(0);
      expect(roster.addCodes).not.toHaveBeenCalled();
    });
    it('มีอาจารย์อีกคนสร้างวิชาเดียวกัน เข้าเฉพาะวิชาของอาจารย์ในตาราง', async () => {
      repo.candidates.mockResolvedValue([{ ...course, id: 'someone-else', teacherName: 'สมหญิง ดีใจ' }, course]);
      repo.savedWith.mockResolvedValue([saved()]);
      expect((await service.importTeaching(teacher, { rows: [row] })).joined).toBe(1);
      expect(roster.addCodes).toHaveBeenCalledExactlyOnceWith(course.id, [student.studentId]);
      // แก้ชื่ออาจารย์ในตารางที่บันทึกไว้ ก็ยังเข้าวิชาตามเอกสาร
      roster.addCodes.mockClear();
      repo.savedWith.mockResolvedValue([saved({ rows: [{ ...row, teacherName: 'สมหญิง ดีใจ' }] })]);
      await service.importTeaching(teacher, { rows: [row] });
      expect(roster.addCodes).toHaveBeenCalledExactlyOnceWith(course.id, [student.studentId]);
    });
    it('ดึงไม่สำเร็จ ตารางของอาจารย์ต้องยังบันทึกได้', async () => {
      repo.savedWith.mockRejectedValue(new Error('database unavailable'));
      const result = await service.importTeaching(teacher, { rows: [row] });
      expect(result.results[0].status).toBe('imported');
      expect(result.joined).toBe(0);
    });
    it('บันทึกไม่ได้สักคาบ ไม่ต้องค้นหานักศึกษา', async () => {
      await service.importTeaching(teacher, { rows: [{ ...row, roomName: 'ไม่มีห้องนี้' }] });
      expect(repo.savedWith).not.toHaveBeenCalled();
    });
  });
  it('checks ownership before reading teacher uploads', async () => {
    courses.getOwned.mockRejectedValue(new Error('not owned'));
    await expect(
      service.preview(teacher, undefined, course.id),
    ).rejects.toThrow('not owned');
    expect(courses.getOwned).toHaveBeenCalledExactlyOnceWith(teacher, course.id);
    expect(ocr.readTimetableDocument).not.toHaveBeenCalled();
  });
  it('verifies document owner before returning the preview and issues a server proof', async () => {
    ocr.readTimetableDocument.mockResolvedValue({ lines: [{ text: 'เลขทะเบียน : 65000001 นายสมชาย ใจดี' }] });
    const buffer = Buffer.from('%PDF-test');
    const draft = await service.preview(student, { buffer, size: buffer.length, mimetype: 'application/pdf' });
    expect(draft.identity).toEqual(identity);
    expect(draft.ownershipProof).toEqual(expect.any(String));
  });
  it('rejects another student document automatically during upload', async () => {
    ocr.readTimetableDocument.mockResolvedValue({ lines: [{ text: 'เลขทะเบียน : 65000002 นายสมชาย ใจดี' }] });
    const buffer = Buffer.from('%PDF-test');
    await expect(service.preview(student, { buffer, size: buffer.length, mimetype: 'application/pdf' })).rejects.toMatchObject({ code: 'TIMETABLE_OWNER_MISMATCH' });
    expect(repo.candidates).not.toHaveBeenCalled();
  });
  it('รูปที่ถ่ายไกลเตือนทั้งนักศึกษาและอาจารย์ ตรวจเจ้าของไม่ผ่านก็บอกว่ารูปไกล', async () => {
    const buffer = Buffer.from('%PDF-test');
    const file = { buffer, size: buffer.length, mimetype: 'application/pdf' };
    const lines = [{ text: 'เลขทะเบียน : 65000001 นายสมชาย ใจดี', score: null }];
    ocr.readTimetableDocument.mockResolvedValue({ lines, far: true });
    expect((await service.preview(student, file)).warnings[0]).toBe(FAR_PHOTO);
    expect((await service.previewTeaching(teacher, file)).warnings[0]).toBe(FAR_PHOTO);
    ocr.readTimetableDocument.mockResolvedValue({ lines });
    expect((await service.preview(student, file)).warnings).not.toContain(FAR_PHOTO);
    for (const text of ['เลขทะเบียน : 65000002 นายสมชาย ใจดี', 'อ่านไม่ออก']) {
      ocr.readTimetableDocument.mockResolvedValue({ lines: [{ text, score: null }], far: true });
      await expect(service.preview(student, file)).rejects.toMatchObject({ code: 'TIMETABLE_PHOTO_FAR', message: FAR_PHOTO });
    }
  });
  it('requires a valid ownership proof to save or enroll even when clients bypass preview', async () => {
    await expect(service.save(student, { rows: [row], ownershipProof: 'forged' })).rejects.toMatchObject({ code: 'TIMETABLE_VERIFICATION_REQUIRED' });
    await expect(service.enroll(student, { rows: [row], ownershipProof: 'forged' })).rejects.toMatchObject({ code: 'TIMETABLE_VERIFICATION_REQUIRED' });
    expect(repo.save).not.toHaveBeenCalled();
    expect(roster.addCodes).not.toHaveBeenCalled();
  });
  it('rejects a disguised image before OCR', async () => {
    await expect(
      service.preview(student, {
        size: 3,
        buffer: Buffer.from('bad'),
        mimetype: 'image/png',
      }),
    ).rejects.toMatchObject({ status: 400, code: 'DOCUMENT_TYPE' });
    expect(ocr.readTimetableDocument).not.toHaveBeenCalled();
  });
  it('ไม่มีไฟล์ ไฟล์ว่าง ไฟล์ใหญ่เกิน หรือขนาดไม่ตรง ไม่ส่งไปอ่าน', async () => {
    const pdf = (size: number) => ({ size, buffer: Buffer.from('%PDF-'), mimetype: 'application/pdf' });
    await expect(service.preview(student, undefined)).rejects.toMatchObject({ code: 'DOCUMENT_REQUIRED' });
    for (const size of [0, 6, 10 * 1024 * 1024 + 1]) {
      await expect(service.preview(student, pdf(size))).rejects.toMatchObject({ code: 'DOCUMENT_SIZE' });
    }
    expect(ocr.readTimetableDocument).not.toHaveBeenCalled();
  });
  it('ยืนยันเจ้าของตารางได้เฉพาะหลักฐานของตัวเอง', async () => {
    expect(await service.verifyOwner(student, { ownershipProof })).toEqual({ identity, ownershipProof });
    await expect(service.verifyOwner({ ...student, id: 'student-2' }, { ownershipProof })).rejects.toMatchObject({ code: 'TIMETABLE_VERIFICATION_REQUIRED' });
  });
  it('rejects student access to teacher imports', async () => {
    await expect(
      service.importCourse(student, course.id, { rows: [row] }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('uses the existing schedule conflict checks and returns per-row outcomes', async () => {
    const { AppError } = await import('../common/app-error.js');
    schedules.create.mockRejectedValue(
      new AppError(409, 'ROOM_CONFLICT', 'ห้องไม่ว่าง'),
    );
    expect(
      (await service.importCourse(teacher, course.id, { rows: [row] }))
        .results[0],
    ).toMatchObject({ status: 'failed', message: 'ห้องไม่ว่าง' });
  });
  it('does not import other course codes or sections', async () => {
    const result = await service.importCourse(teacher, course.id, {
      rows: [
        { ...row, courseCode: 'MA101' },
        { ...row, section: '002' },
      ],
    });
    expect(result.results.every((r) => r.status === 'failed')).toBe(true);
    expect(schedules.create).not.toHaveBeenCalled();
  });
  it('does not import repeated schedules', async () => {
    schedules.list.mockResolvedValue([{ ...row, roomId: 'room-1' }]);
    expect(
      (await service.importCourse(teacher, course.id, { rows: [row] }))
        .results[0].status,
    ).toBe('existing');
    expect(schedules.create).not.toHaveBeenCalled();
  });
});

describe('อ่านตารางจากไฟล์ที่ OCR เขียนมาไม่ครบ', () => {
  const codes = (text: string) => extractTimetable([{ text }]).rows.map((item) => item.courseCode);
  it('ตารางที่ไม่ปิดแถว ได้ครบทุกวิชา ข้อความหลังแถวไม่หาย', () => {
    const cells = (code: string, day: string) => `<td>${code}</td><td>${day}</td><td>09:00-12:00</td>`;
    const head = '<tr><th>รหัสวิชา</th><th>วัน</th><th>เวลา</th>';
    expect(codes(`<table>${head}<tr>${cells('CE360', 'จันทร์')}<tr>${cells('CE361', 'อังคาร')}`)).toEqual(['CE360', 'CE361']);
    expect(codes(`<table>${head}</tr><tr>${cells('CE360', 'จันทร์')}</tr></table>\nCE362 วันพุธ 09:00-12:00`)).toEqual(['CE360', 'CE362']);
  });

  it('ช่องที่ขึ้นบรรทัดใหม่กลางแถว ยังเป็นวิชาเดียวกัน', () => {
    const [read] = extractTimetable([{ text: '<table><tr><th>รหัสวิชา</th><th>ชื่อวิชา</th><th>วัน</th><th>เวลา</th></tr><tr><td>CE360</td>\n<td>การพัฒนา\nโปรแกรม</td>\n<td>จันทร์</td>\n<td>09:00-12:00</td></tr></table>' }]).rows;
    expect(read).toMatchObject({ courseCode: 'CE360', courseName: 'การพัฒนา โปรแกรม', weekday: 1, startTime: '09:00', endTime: '12:00' });
  });

  it('ตารางที่ไม่มีเส้นปิดหัวท้าย ช่องยังตรงกับหัวตาราง', () => {
    const table = (edge: string) => extractTimetable([
      { text: `${edge}รหัสวิชา | ชื่อวิชา | กลุ่ม | วัน | เวลา${edge}` },
      { text: `${edge}CE360 | ฐานข้อมูล | 002 | จันทร์ | 09:00-12:00${edge}` },
    ]).rows;
    expect(table('')).toEqual(table(' | '));
    expect(table('')[0]).toMatchObject({ courseCode: 'CE360', courseName: 'ฐานข้อมูล', section: '002', weekday: 1 });
  });

  it('แถวที่ช่องรหัสวิชาว่าง ไม่เอารหัสจากช่องอื่นมาเป็นวิชา', () => {
    const rows = extractTimetable([
      { text: '| รหัสวิชา | ชื่อวิชา | วัน | เวลา |' },
      { text: '| - | ต่อจาก CE360 | จันทร์ | 09:00-12:00 |' },
      { text: '| CE361 | ต่อจาก CE360 | อังคาร | 09:00-12:00 |' },
    ]).rows;
    expect(rows.map((item) => [item.courseCode, item.weekday])).toEqual([['CE361', 2]]);
  });
});

describe('ไฟล์ตารางเรียนที่ใช้ไม่ได้', () => {
  const ocr = { readTimetableDocument: vi.fn() };
  const make = () => new TimetablesService(ocr as unknown as LeaveOcrClient, {} as CoursesService, {} as SchedulesService, {} as RoomsRepo, {} as TimetablesRepo, {} as AutoEnrollService, { supabaseServiceRoleKey: 's' } as AppConfig);
  const file = (buffer: Buffer, mimetype = 'application/pdf', size = buffer.length) => ({ buffer, mimetype, size });
  const pdf = (size: number) => { const buffer = Buffer.alloc(size, 32); buffer.write('%PDF-'); return buffer; };

  it('ว่าง ใหญ่เกิน 10 MB ขนาดไม่ตรง หรือเนื้อในไม่ใช่ชนิดที่บอก ไม่ส่งไปอ่าน', async () => {
    ocr.readTimetableDocument.mockReset();
    const failure = (input?: ReturnType<typeof file>) => make().preview(student, input).then(() => null, (error: { getStatus(): number; code: string }) => `${error.getStatus()} ${error.code}`);
    expect(await failure()).toBe('400 DOCUMENT_REQUIRED');
    expect(await failure(file(Buffer.alloc(0)))).toBe('413 DOCUMENT_SIZE');
    expect(await failure(file(pdf(10 * 1024 * 1024 + 1)))).toBe('413 DOCUMENT_SIZE');
    expect(await failure(file(pdf(100), 'application/pdf', 99))).toBe('413 DOCUMENT_SIZE');
    for (const wrong of [file(Buffer.from('hello')), file(pdf(100), 'image/png'), file(Buffer.from('MZ'), 'application/x-msdownload')]) expect(await failure(wrong)).toMatch(/^4/);
    expect(ocr.readTimetableDocument).not.toHaveBeenCalled();
  });

  it('ไฟล์ 10 MB พอดีอ่านได้', async () => {
    ocr.readTimetableDocument.mockReset().mockResolvedValue({ lines: [] });
    await make().preview(student, file(pdf(10 * 1024 * 1024))).catch(() => undefined);
    expect(ocr.readTimetableDocument).toHaveBeenCalledTimes(1);
  });
});
