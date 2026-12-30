import { dbFails, fakeDb, page } from '../../test/fixtures/fake-db.js';
import { SupabaseCoursesRepo } from './courses.repo.js';
import { SupabaseRosterRepo } from './roster.repo.js';

const row = { id: 'c1', code: 'CS101', name: 'เขียนโปรแกรม', section: null, teacher_id: 't1' };
const course = { id: 'c1', code: 'CS101', name: 'เขียนโปรแกรม', section: null, teacherId: 't1' };

describe('รายวิชา', () => {
  it('แอดมินเห็นครบแม้เกิน 1000 วิชา', async () => {
    const rows = Array.from({ length: 1200 }, (_, n) => ({ ...row, id: `c${n}` }));
    const { db } = fakeDb((request) => page(rows, request));
    const all = await new SupabaseCoursesRepo(db).listAll();
    expect(new Set(all.map(({ id }) => id)).size).toBe(1200);
  });

  it('อาจารย์เห็นเฉพาะวิชาของตัวเอง', async () => {
    const { db, requests } = fakeDb(() => [row]);
    expect(await new SupabaseCoursesRepo(db).listByTeacher('t1')).toEqual([course]);
    expect(requests[0]).toMatchObject({ path: 'courses', query: { teacher_id: 'eq.t1' } });
  });

  it('ไม่มีวิชานี้ได้ null', async () => {
    const { db } = fakeDb(() => []);
    expect(await new SupabaseCoursesRepo(db).findById('c1')).toBeNull();
  });

  it('แก้บางช่อง ไม่ส่งช่องที่ไม่ได้แก้ และล้างกลุ่มเรียนได้', async () => {
    const { db, requests } = fakeDb(() => row);
    const repo = new SupabaseCoursesRepo(db);
    await repo.update('c1', { name: 'ใหม่' });
    await repo.update('c1', { section: null });
    expect(requests.map(({ method, query, body }) => [method, query.id, body])).toEqual([
      ['PATCH', 'eq.c1', { name: 'ใหม่' }],
      ['PATCH', 'eq.c1', { section: null }],
    ]);
  });

  it('เพิ่มวิชาแล้วได้วิชาที่บันทึกจริงกลับมา', async () => {
    const { db, requests } = fakeDb(() => row);
    const { id: _id, ...input } = course;
    expect(await new SupabaseCoursesRepo(db).insert(input)).toEqual(course);
    expect(requests[0].body).toEqual({ code: 'CS101', name: 'เขียนโปรแกรม', section: null, teacher_id: 't1' });
  });

  it.each([[[{ id: 'c1' }], true], [[], false]])('ลบแล้วบอกว่ามีให้ลบไหม %o', async (deleted, expected) => {
    const { db, requests } = fakeDb(() => deleted);
    expect(await new SupabaseCoursesRepo(db).remove('c1')).toBe(expected);
    expect(requests[0]).toMatchObject({ method: 'DELETE', query: { id: 'eq.c1' } });
  });

  it('เช็กว่าเป็นอาจารย์จากบทบาท ไม่ใช่แค่มีบัญชี', async () => {
    const { db, requests } = fakeDb(() => []);
    expect(await new SupabaseCoursesRepo(db).isTeacher('u1')).toBe(false);
    expect(requests[0].query).toMatchObject({ id: 'eq.u1', role: 'eq.teacher' });
  });

  it('กฎเช็กชื่อ: ยังไม่ตั้งได้ null ตั้งแล้วบันทึกทับของวิชาเดิม', async () => {
    const rules = { late_after_min: 10, absent_after_min: null, out_of_room_limit_min: 20, max_missed: 3 };
    const { db, requests } = fakeDb(({ method }) => (method === 'GET' ? [] : rules));
    const repo = new SupabaseCoursesRepo(db);
    expect(await repo.getRules('c1')).toBeNull();
    const saved = { lateAfterMin: 10, absentAfterMin: null, outOfRoomLimitMin: 20, maxMissed: 3 };
    expect(await repo.saveRules('c1', saved)).toEqual(saved);
    expect(requests[1]).toMatchObject({ query: { on_conflict: 'course_id' }, body: { course_id: 'c1', ...rules } });
  });
});

describe('รายชื่อนักศึกษา', () => {
  it('ไม่มีรหัสให้เพิ่มก็ไม่ยิงฐานข้อมูล', async () => {
    const { db, requests } = fakeDb(() => []);
    await new SupabaseRosterRepo(db).addCodes('c1', []);
    expect(requests).toEqual([]);
  });

  it('เพิ่มรหัสที่มีอยู่แล้วไม่ล้มและไม่ทับวันที่เพิ่มเดิม', async () => {
    const { db, requests } = fakeDb(() => new Response(null, { status: 201 }));
    await new SupabaseRosterRepo(db).addCodes('c1', ['66000001', '66000002']);
    expect(requests[0]).toMatchObject({
      method: 'POST',
      path: 'enrollments',
      query: { on_conflict: 'course_id,student_code' },
      body: [{ course_id: 'c1', student_code: '66000001' }, { course_id: 'c1', student_code: '66000002' }],
    });
    expect(requests[0].prefer).toContain('resolution=ignore-duplicates');
  });

  it.each([true, false])('เอาออกผ่านฟังก์ชันที่จำชื่อไว้ด้วย ได้ผล %s', async (removed) => {
    const { db, requests } = fakeDb(() => removed);
    expect(await new SupabaseRosterRepo(db).removeCode('c1', '66000001')).toBe(removed);
    expect(requests[0]).toMatchObject({
      path: 'rpc/remove_enrollment', body: { p_course_id: 'c1', p_student_code: '66000001' },
    });
  });

  it('วิชาที่เรียนกับวิชาที่ถูกเอาออกอ่านคนละตาราง', async () => {
    const { db } = fakeDb(({ path }) => [{ course_id: path }]);
    const repo = new SupabaseRosterRepo(db);
    expect(await repo.courseIdsOf('66000001')).toEqual(['enrollments']);
    expect(await repo.removedCourseIds('66000001')).toEqual(['enrollment_removals']);
  });

  it('หาบัญชีทีละ 50 รหัส คนที่ยังไม่ยืนยันบัตรไม่นับว่ายืนยัน', async () => {
    const codes = Array.from({ length: 120 }, (_, n) => String(66000000 + n));
    const { db, requests } = fakeDb(({ query }) =>
      query.student_id.slice(4, -1).split(',').map((code) => ({
        id: `u${code}`, full_name: null, student_id: code, identity_verified_at: code === '66000000' ? '2026-12-01T00:00:00Z' : null,
      })),
    );
    const accounts = await new SupabaseRosterRepo(db).accountsByCodes(codes);
    expect(requests).toHaveLength(3);
    expect(accounts.map(({ studentCode }) => studentCode)).toEqual(codes);
    expect(accounts.filter(({ identityVerified }) => identityVerified).map(({ userId }) => userId)).toEqual(['u66000000']);
  });

  it('ลงทะเบียนใบหน้าไม่ครบทุกท่ายังไม่นับ', async () => {
    const poses = (user: string, list: string[]) => list.map((pose) => ({ user_id: user, pose }));
    const { db } = fakeDb(() => [...poses('ครบ', ['front', 'left', 'right', 'up', 'down']), ...poses('ขาด', ['front', 'left'])]);
    expect(await new SupabaseRosterRepo(db).faceEnrolledUserIds(['ครบ', 'ขาด'])).toEqual(['ครบ']);
  });

  it('รูปที่เซ็นไม่ได้ข้ามไป คนอื่นยังได้รูปของตัวเอง', async () => {
    const { db, requests } = fakeDb(({ path }) =>
      path === 'face_profiles'
        ? [{ user_id: 'u1', image_path: 'u1/a.jpg' }, { user_id: 'u2', image_path: 'u2/b.jpg' }]
        : [{ path: 'u2/b.jpg', signedURL: '/object/sign/faces/u2/b.jpg?token=x', error: null }, { path: 'u1/a.jpg', signedURL: null, error: 'missing' }],
    );
    const urls = await new SupabaseRosterRepo(db).frontImageUrls(['u1', 'u2'], 60);
    expect([...urls.keys()]).toEqual(['u2']);
    expect(urls.get('u2')).toContain('u2/b.jpg?token=x');
    expect(requests[0].query.pose).toBe('eq.front');
    expect(requests[1].body).toMatchObject({ expiresIn: 60, paths: ['u1/a.jpg', 'u2/b.jpg'] });
  });

  it('เซ็นรูปไม่สำเร็จบอกว่าล่ม', async () => {
    const { db } = fakeDb(({ path }) => (path === 'face_profiles' ? [{ user_id: 'u1', image_path: 'a' }] : dbFails()));
    await expect(new SupabaseRosterRepo(db).frontImageUrls(['u1'], 60)).rejects.toMatchObject({ code: 'DB_UNAVAILABLE' });
  });

  it('วันที่เพิ่มเข้ารายชื่อ', async () => {
    const { db } = fakeDb(() => [{ student_code: '66000001', added_at: '2026-12-01T00:00:00+00:00' }]);
    const repo = new SupabaseRosterRepo(db);
    expect(await repo.addedDates('c1')).toEqual(new Map([['66000001', new Date('2026-12-01T00:00:00Z')]]));
    expect(await repo.listCodes('c1')).toEqual(['66000001']);
    expect(await repo.removedCodes('c1')).toEqual(['66000001']);
  });
});
