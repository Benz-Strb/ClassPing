import { randomUUID } from 'node:crypto';
import type { AppUser } from '../users/users.service.js';
import type { Course, CoursesRepo } from './courses.repo.js';
import { CoursesService } from './courses.service.js';
import type { RosterRepo, StudentAccount } from './roster.repo.js';
import { RosterService } from './roster.service.js';

// enrollments + users + face_profiles ปลอมในหน่วยความจำ
class InMemoryRosterRepo implements RosterRepo {
  enrollments = new Map<string, Set<string>>();
  accounts: StudentAccount[] = [];
  faceUserIds = new Set<string>();

  async listCodes(courseId: string) {
    return [...(this.enrollments.get(courseId) ?? [])].sort();
  }
  async addedDates() {
    return new Map<string, Date>();
  }
  async addCodes(courseId: string, codes: string[]) {
    const set = this.enrollments.get(courseId) ?? new Set<string>();
    codes.forEach((c) => set.add(c));
    this.enrollments.set(courseId, set);
  }
  async removeCode(courseId: string, code: string) {
    return this.enrollments.get(courseId)?.delete(code) ?? false;
  }
  async courseIdsOf() {
    return [];
  }
  async removedCourseIds() {
    return [];
  }
  async removedCodes() {
    return [];
  }
  async accountsByCodes(codes: string[]) {
    return this.accounts.filter((a) => codes.includes(a.studentCode));
  }
  async faceEnrolledUserIds(userIds: string[]) {
    return userIds.filter((id) => this.faceUserIds.has(id));
  }
  signed: string[][] = [];
  async frontImageUrls(userIds: string[]) {
    this.signed.push(userIds);
    return new Map(userIds.map((id) => [id, `https://signed/${id}`]));
  }
}

const user = (role: AppUser['role'] = 'teacher'): AppUser => ({
  id: randomUUID(),
  email: 'x@dpu.ac.th',
  fullName: null,
  role,
  studentId: null,
  pdpaConsentAt: null,
  identityVerifiedAt: null,
});

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    const e = error as { getStatus(): number; code: string; message: string };
    return { status: e.getStatus(), code: e.code, message: e.message };
  }
  throw new Error('คาดว่าจะ throw แต่ไม่ throw');
}

function setup() {
  const owner = user();
  const course: Course = {
    id: randomUUID(),
    code: 'CS101',
    name: 'x',
    section: null,
    teacherId: owner.id,
  };
  const courses = new CoursesService({
    findById: async (id: string) => (id === course.id ? course : null),
  } as unknown as CoursesRepo);
  const repo = new InMemoryRosterRepo();
  return { owner, course, repo, service: new RosterService(courses, repo) };
}

describe('RosterService', () => {
  it('เพิ่มแล้วแยกผล เพิ่มใหม่ / มีอยู่แล้ว / ไม่ถูกต้อง', async () => {
    const { owner, course, service } = setup();
    await service.add(owner, course.id, { codes: '66112106' });

    expect(
      await service.add(owner, course.id, { codes: '66112106\n66112126 abc 66112126' }),
    ).toEqual({ added: ['66112126'], alreadyEnrolled: ['66112106'], invalid: ['abc'] });
  });

  it('วางครั้งละเกิน 500 รหัสได้ 400', async () => {
    const { owner, course, service } = setup();
    const codes = Array.from({ length: 501 }, (_, i) => String(66000000 + i)).join('\n');
    expect(await rejection(service.add(owner, course.id, { codes }))).toMatchObject({
      status: 400,
      code: 'BAD_REQUEST',
    });
  });

  it('วิชาหนึ่งมีได้ 1000 คน เกินแล้วบอก ไม่เพิ่มให้บางส่วน', async () => {
    const { owner, course, service } = setup();
    const paste = (from: number, count: number) =>
      service.add(owner, course.id, { codes: Array.from({ length: count }, (_, i) => 66000000 + from + i).join(' ') });
    await paste(0, 500);
    expect(await rejection(paste(500, 500).then(() => paste(1000, 1)))).toMatchObject({ status: 400, code: 'COURSE_FULL' });
    expect(await service.list(owner, course.id)).toHaveLength(1000);
    // รหัสที่มีอยู่แล้วไม่นับเพิ่ม
    expect((await paste(0, 10)).alreadyEnrolled).toHaveLength(10);
  });

  it('วาง 200 รหัสครั้งเดียวได้ครบ', async () => {
    const { owner, course, service } = setup();
    const codes = Array.from({ length: 200 }, (_, i) => String(66000000 + i)).join(', ');
    expect((await service.add(owner, course.id, { codes })).added).toHaveLength(200);
  });

  it('body ไม่มี codes ได้ 400', async () => {
    const { owner, course, service } = setup();
    expect((await rejection(service.add(owner, course.id, {}))).status).toBe(400);
  });

  it('รายชื่อบอกว่าใคร login แล้ว ใครลงทะเบียนหน้าแล้ว เรียงตามรหัส', async () => {
    const { owner, course, repo, service } = setup();
    await service.add(owner, course.id, { codes: '66112126 66112106 66112199' });
    repo.accounts = [
      { studentCode: '66112106', userId: 'u1', fullName: 'เบนซ์', identityVerified: true },
      { studentCode: '66112126', userId: 'u2', fullName: 'ฟิล์ม', identityVerified: false },
    ];
    repo.faceUserIds.add('u1');
    repo.faceUserIds.add('u2');

    expect(await service.list(owner, course.id)).toEqual([
      {
        studentCode: '66112106',
        fullName: 'เบนซ์',
        hasLoggedIn: true,
        identityVerified: true,
        faceEnrolled: true,
        faceImageUrl: 'https://signed/u1',
      },
      {
        studentCode: '66112126',
        fullName: 'ฟิล์ม',
        hasLoggedIn: true,
        identityVerified: false,
        faceEnrolled: false,
        faceImageUrl: null,
      },
      {
        studentCode: '66112199',
        fullName: null,
        hasLoggedIn: false,
        identityVerified: false,
        faceEnrolled: false,
        faceImageUrl: null,
      },
    ]);
    // ขอ URL รูปเฉพาะคนที่ยืนยันบัตรแล้ว
    expect(repo.signed).toEqual([['u1']]);
  });

  it('ไม่มีใครยืนยันบัตร ไม่ต้องขอ URL รูป', async () => {
    const { owner, course, repo, service } = setup();
    await service.add(owner, course.id, { codes: '66112106' });
    await service.list(owner, course.id);
    expect(repo.signed).toEqual([]);
  });

  it('เอาออกได้ และรหัสที่ไม่มีในวิชาได้ 404 STUDENT_NOT_IN_COURSE', async () => {
    const { owner, course, service } = setup();
    await service.add(owner, course.id, { codes: '66112106' });
    await service.remove(owner, course.id, '66112106');
    expect(await service.list(owner, course.id)).toEqual([]);
    expect(await rejection(service.remove(owner, course.id, '66112106'))).toMatchObject({
      status: 404,
      code: 'STUDENT_NOT_IN_COURSE',
    });
  });

  it('วิชาของคนอื่นได้ 404 COURSE_NOT_FOUND ทุก route', async () => {
    const { course, service } = setup();
    const other = user();
    const notFound = { status: 404, code: 'COURSE_NOT_FOUND' };
    expect(await rejection(service.list(other, course.id))).toMatchObject(notFound);
    expect(await rejection(service.add(other, course.id, { codes: '1' }))).toMatchObject(notFound);
    expect(await rejection(service.remove(other, course.id, '1'))).toMatchObject(notFound);
  });

  it('entries คืนรายชื่อพร้อม userId (คนที่ยังไม่ login ได้ null) ไม่ตรวจสิทธิ์', async () => {
    const { owner, course, repo, service } = setup();
    await service.add(owner, course.id, { codes: '66112106 66112199' });
    repo.accounts = [
      { studentCode: '66112106', userId: 'u1', fullName: 'เบนซ์', identityVerified: true },
    ];
    expect(await service.entries(course.id)).toEqual([
      {
        studentCode: '66112106',
        userId: 'u1',
        fullName: 'เบนซ์',
        hasLoggedIn: true,
        identityVerified: true,
        faceEnrolled: false,
      },
      {
        studentCode: '66112199',
        userId: null,
        fullName: null,
        hasLoggedIn: false,
        identityVerified: false,
        faceEnrolled: false,
      },
    ]);
  });

  it('ครบทุกท่าแต่ยังไม่ยืนยันบัตร ไม่นับว่าลงทะเบียนหน้า และกล้องไม่เทียบ', async () => {
    const { owner, course, repo, service } = setup();
    await service.add(owner, course.id, { codes: '66112106' });
    repo.accounts = [
      { studentCode: '66112106', userId: 'u1', fullName: null, identityVerified: false },
    ];
    repo.faceUserIds.add('u1');
    expect((await service.entries(course.id))[0].faceEnrolled).toBe(false);
    expect(await service.enrolledUserIds(course.id)).toEqual([]);
  });

  it('enrolledUserIds คืนเฉพาะคนที่ login และยืนยันบัตรแล้ว (แผน 5 ใช้เลือกคนไปเทียบหน้า)', async () => {
    const { owner, course, repo, service } = setup();
    await service.add(owner, course.id, { codes: '66112106 66112199' });
    repo.accounts = [
      { studentCode: '66112106', userId: 'u1', fullName: null, identityVerified: true },
    ];
    expect(await service.enrolledUserIds(course.id)).toEqual(['u1']);
  });

  it('accountIds รวมคนที่ยังไม่ได้ยืนยันบัตร (ใช้ส่งแจ้งเตือน) คนที่ไม่เคย login ไม่มี', async () => {
    const { owner, course, repo, service } = setup();
    await service.add(owner, course.id, { codes: '66112106 66112199 66112200' });
    repo.accounts = [
      { studentCode: '66112106', userId: 'u1', fullName: null, identityVerified: true },
      { studentCode: '66112199', userId: 'u2', fullName: null, identityVerified: false },
    ];
    expect(await service.accountIds(course.id)).toEqual(['u1', 'u2']);
  });
});
