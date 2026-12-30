import { describe, expect, it } from 'vitest';
import { saveTimetableSchema } from './saved-timetable.js';
import { checkTimetableIdentity, documentCourses, documentTeachers, inDocument, readTimetableIdentity, readTimetableProof, signTimetableIdentity, verifyTimetableIdentity } from './timetable-identity.js';
import type { AppUser } from '../users/users.service.js';

const user = { id: 'user-1', studentId: '66112126', fullName: 'กิตตินันท์ บุญคุ้ม' } as AppUser;
const identity = { studentId: '66112126', fullName: 'นายกิตตินันท์ บุญคุ้ม' };
describe('timetable owner verification', () => {
  it('separates registration number and name in both inline and detached PDF text', () => {
    expect(readTimetableIdentity('เลขทะเบียน : 66112126 นายกิตตินันท์ บุญคุ้ม')).toEqual(identity);
    expect(readTimetableIdentity('เลขทะเบียน :\nประเภทแผนการศึกษา :\n66112126 นายกิตตินันท์ บุญคุ้ม\nหลักสูตร :')).toEqual(identity);
  });
  it.each([' ', '\n', ' | '])('reads the student before the registration label with separator %j', separator => {
    const header = [
      'ตารางเรียนสำหรับนักศึกษา ประจำภาคเรียนที่ 1 ปีการศึกษา 2569',
      `${identity.fullName}${separator}เลขทะเบียน 66112126`,
      'วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี',
    ].join('\n');
    const parsed = readTimetableIdentity(header);
    expect(parsed).toEqual(identity);
    expect(() => checkTimetableIdentity(user, parsed)).not.toThrow();
  });
  it('reads a registration number on its own OCR line', () => {
    const parsed = readTimetableIdentity('นายคนอื่น ใจดี\nเลขทะเบียน\n66112126\nวิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี');
    expect(parsed).toEqual({ studentId: user.studentId, fullName: 'นายคนอื่น ใจดี' });
  });
  it('does not treat an institution as a student or accept conflicting headers', () => {
    expect(readTimetableIdentity('เลขทะเบียน 66112126\nวิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี')).toBeNull();
    expect(readTimetableIdentity('นายคนอื่น ใจดี เลขทะเบียน 66112126\nเลขทะเบียน 66112126 นายกิตตินันท์ บุญคุ้ม')).toBeNull();
  });
  it('accepts harmless titles and whitespace differences', () => {
    expect(() => checkTimetableIdentity(user, identity)).not.toThrow();
  });
  it.each(['Kittinan Boomkoom', 'กิตตินันท์ นามสกุลใหม่', null])('accepts a matching student number when the account name is %j', fullName => {
    const account = { ...user, fullName };
    const proof = signTimetableIdentity(user.id, identity, '2099-01-01T00:00:00Z', 'secret');
    expect(verifyTimetableIdentity(account, proof, 'secret')).toEqual(identity);
  });
  it('rejects documents combining multiple student identities', () => {
    expect(readTimetableIdentity('เลขทะเบียน : 66112126 นายกิตตินันท์ บุญคุ้ม\nเลขทะเบียน : 66112127 นายคนอื่น ใจดี')).toBeNull();
  });
  it.each([null, { ...identity, studentId: '66112127' }])('rejects missing or mismatching identity: %j', value => {
    expect(() => checkTimetableIdentity(user, value)).toThrow();
  });
  it('rejects altered proofs, another user and expired proofs', () => {
    const proof = signTimetableIdentity(user.id, identity, '2099-01-01T00:00:00Z', 'secret');
    expect(verifyTimetableIdentity(user, proof, 'secret')).toEqual(identity);
    expect(() => verifyTimetableIdentity(user, proof + 'x', 'secret')).toThrow();
    expect(() => verifyTimetableIdentity({ ...user, id: 'other' }, proof, 'secret')).toThrow();
    expect(() => verifyTimetableIdentity(user, signTimetableIdentity(user.id, identity, '2020-01-01', 'secret'), 'secret')).toThrow();
  });
  it('รหัสในบัญชีเปลี่ยนไปหลังอัปโหลด บอกว่าเอกสารไม่ตรงกับบัญชี', () => {
    const proof = signTimetableIdentity(user.id, identity, null, 'secret');
    expect(() => verifyTimetableIdentity({ ...user, studentId: '66112127' }, proof, 'secret'))
      .toThrow(expect.objectContaining({ code: 'TIMETABLE_OWNER_MISMATCH' }));
  });
  it('accepts permanent server proofs while still rejecting forged permanent proofs', () => {
    const proof = signTimetableIdentity(user.id, identity, null, 'secret');
    expect(verifyTimetableIdentity(user, proof, 'secret')).toEqual(identity);
    expect(() => verifyTimetableIdentity({ ...user, id: 'other' }, proof, 'secret')).toThrow();
    expect(() => verifyTimetableIdentity(user, proof + 'x', 'secret')).toThrow();
  });
  it('signs the courses read from the document and accepts only those courses', () => {
    const courses = documentCourses([
      { courseCode: 'ce 360', section: '001' },
      { courseCode: 'CE360', section: '001' },
      { courseCode: 'CE498', section: '' },
    ]);
    expect(courses).toHaveLength(2);
    const proof = signTimetableIdentity(user.id, identity, '2099-01-01T00:00:00Z', 'secret', courses);
    const read = readTimetableProof(user, proof, 'secret').courses;
    expect(inDocument(read, 'CE360', '001')).toBe(true);
    expect(inDocument(read, 'CE360', '002')).toBe(false);
    expect(inDocument(read, 'CE452', '001')).toBe(false);
    // เอกสารไม่ระบุกลุ่ม รับทุกกลุ่มของรหัสนั้น
    expect(inDocument(read, 'CE498', '315')).toBe(true);
  });
  it('เซ็นชื่ออาจารย์ที่อ่านได้ไปด้วย วิชาเดียวมีหลายคนได้', () => {
    const courses = documentCourses([
      { courseCode: 'CE360', section: '001', teacherName: 'อ.สมชาย ใจดี' },
      { courseCode: 'ce 360', section: '1', teacherName: 'อ.สมหญิง ดีใจ' },
      { courseCode: 'CE360', section: '001', teacherName: 'อ.สมชาย ใจดี' },
      { courseCode: 'CE452', section: '001', teacherName: '' },
    ]);
    const read = readTimetableProof(user, signTimetableIdentity(user.id, identity, null, 'secret', courses), 'secret').courses;
    expect(documentTeachers(read, 'CE360', '001')).toEqual(['อ.สมชาย ใจดี', 'อ.สมหญิง ดีใจ']);
    expect(documentTeachers(read, 'CE452', '001')).toEqual([]);
    expect(documentTeachers(read, 'CE999', '001')).toEqual([]);
  });
  it('ตารางที่มีหลายวิชาและชื่ออาจารย์ยาว ใบยืนยันยังบันทึกได้', () => {
    const courses = documentCourses(Array.from({ length: 15 }, (_, i) => (
      { courseCode: `CE${300 + i}`, section: '001', teacherName: `ผศ.ดร.${'ก'.repeat(190)}${i}` })));
    const ownershipProof = signTimetableIdentity(user.id, identity, null, 'secret', courses);
    expect(saveTimetableSchema.shape.ownershipProof.safeParse(ownershipProof).success).toBe(true);
  });
});

describe('หลักฐานตารางเรียนที่ถูกแก้', () => {
  const proof = () => signTimetableIdentity(user.id, identity, null, 'secret');
  it.each([
    ['ลายเซ็นยาวเท่าเดิมแต่ผิด', (text: string) => { const [body, sign] = text.split('.'); return `${body}.${sign[0] === 'A' ? 'B' : 'A'}${sign.slice(1)}`; }],
    ['เนื้อหาถูกแก้', (text: string) => { const [body, sign] = text.split('.'); return `${Buffer.from(Buffer.from(body, 'base64url').toString().replace('66112126', '66112127')).toString('base64url')}.${sign}`; }],
    ['ไม่มีลายเซ็น', (text: string) => text.split('.')[0]],
    ['มีส่วนเกินต่อท้าย', (text: string) => `${text}.x`],
    ['เซ็นด้วยรหัสอื่น', () => signTimetableIdentity(user.id, identity, null, 'other')],
  ])('%s ใช้ไม่ได้', (_name, change) => {
    expect(() => verifyTimetableIdentity(user, proof(), 'secret')).not.toThrow();
    expect(() => verifyTimetableIdentity(user, change(proof()), 'secret')).toThrow();
  });

  it('บอกได้ว่าเอกสารไม่มีชื่อ หรือเป็นของคนอื่น', () => {
    const failure = (read: Parameters<typeof checkTimetableIdentity>[1]) => { try { checkTimetableIdentity(user, read); } catch (error) { const e = error as { getStatus(): number; code: string }; return [e.getStatus(), e.code]; } };
    expect(failure(null)).toEqual([400, 'TIMETABLE_IDENTITY_MISSING']);
    expect(failure({ ...identity, studentId: '66000009' })).toEqual([403, 'TIMETABLE_OWNER_MISMATCH']);
  });

  it('แถวที่ไม่มีรหัสวิชาไม่เข้าไปในหลักฐาน', () => {
    expect(documentCourses([{ courseCode: ' ', section: '1' }, { courseCode: 'CE360', section: null }])).toEqual([{ code: 'CE360', section: '', teachers: [] }]);
  });
});
