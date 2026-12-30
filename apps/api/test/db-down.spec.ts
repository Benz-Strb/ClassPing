import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseAdminRepo } from '../src/admin/admin.repo.js';
import { SupabaseAttendanceAdminRepo } from '../src/attendance/attendance-admin.repo.js';
import { SupabaseAttendanceRepo, type CameraRecord } from '../src/attendance/attendance.repo.js';
import { SupabaseCameraRepo } from '../src/camera/camera.repo.js';
import { SupabaseCleanupRepo } from '../src/cleanup/cleanup.repo.js';
import { SupabaseCoursesRepo } from '../src/courses/courses.repo.js';
import { SupabaseRosterRepo } from '../src/courses/roster.repo.js';
import { SupabaseDoorRepo } from '../src/door/door.repo.js';
import { SupabaseEnrollmentRepo } from '../src/enrollment/enrollment.repo.js';
import { SupabaseExamsRepo } from '../src/exams/exams.repo.js';
import { SupabaseLeaveRepo } from '../src/leave/leave.repo.js';
import { SupabaseLiveRepo } from '../src/media/live.repo.js';
import { SupabaseReportsRepo } from '../src/reports/reports.repo.js';
import { RoomsRepo } from '../src/rooms/rooms.repo.js';
import { SupabaseSchedulesRepo } from '../src/schedules/schedules.repo.js';
import { SupabaseSessionsRepo } from '../src/sessions/sessions.repo.js';
import { StudentStudiesService } from '../src/sessions/student-studies.service.js';
import { TimetablesRepo } from '../src/timetables/timetables.repo.js';
import { UsersService } from '../src/users/users.service.js';
import { dbFails, fakeDb, page, type DbRequest } from './fixtures/fake-db.js';

const at = new Date('2027-01-04T02:00:00Z');
const day = '2027-01-04';
const bytes = Buffer.from('x');
const record: CameraRecord = {
  sessionId: 's', userId: 'u', status: 'present', firstSeenAt: at, confidence: 0.9, imagePath: null, reviewReason: null,
};
const exam = {
  courseId: 'c', title: 'กลางภาค', onDate: day, startsAt: at, endsAt: at, roomId: 'r',
  lateAfterMin: 15, absentAfterMin: null, outOfRoomLimitMin: 10,
};
const schedule = { courseId: 'c', weekday: 1, startTime: '09:00', endTime: '12:00', roomId: 'r' };
const session = { scheduleId: null, courseId: 'c', roomId: 'r', onDate: day, startsAt: at, endsAt: at };
const leave = { studentId: 'u', reason: 'ป่วย', path: 'p', fileName: 'f', mime: 'application/pdf', size: 1 };
const rect = { x1: 0, y1: 0, x2: 1, y2: 1 };
const zones = { restPreset: null, zones: [{ name: 'หน้า', widePreset: 1, zooms: [{ name: 'ซ้าย', preset: 2, rect }] }] };
const timetable = { rows: [], savedAt: day, expiresAt: day, identity: null, ownershipProof: null } as unknown as Parameters<TimetablesRepo['save']>[1];

// ทุกคำสั่งของทุกไฟล์ที่คุยกับฐานข้อมูล ชื่อคำสั่งกับค่าที่ส่ง ช่องสุดท้ายคือของที่ใช้สร้างนอกจากฐานข้อมูล
const repos: [new (db: SupabaseClient, dep: never) => object, Record<string, unknown[]>, unknown?][] = [
  [SupabaseAdminRepo, {
    listVideoViews: [day, day], listUsers: [], findUser: ['u'], countTaughtCourses: ['u'], updateUserRole: ['u', 'teacher'],
    listRooms: [], importRooms: [['593']], createRoom: ['593'], listCameras: [], replaceZones: ['cam', zones],
  }],
  [SupabaseAttendanceAdminRepo, {
    session: ['s'], rules: ['c'], listBySession: ['s'], recentUnknown: ['s', 5], signCaptures: [['a.jpg'], 60],
    setStatus: ['s', 'u', 'present', 't'], moveRow: ['s', 'u', 'v', 'present', 't'], deleteRow: ['s', 'u'], usersByIds: [['u']],
    insertUnknown: ['s', 'a.jpg', at],
  }],
  [SupabaseAttendanceRepo, {
    sessionContext: ['s'], faceEmbeddings: [['u'], 'm'], findMany: ['s', ['u']], insertIfAbsent: [record], replacePending: [record],
    insertUnknown: ['s', 'a.jpg', at], unknownBefore: [at], deleteUnknown: [['x']], uploadCapture: ['a.jpg', bytes], removeCaptures: [['a.jpg']],
  }],
  [SupabaseCameraRepo, {
    findByTokenHash: ['h'], findById: ['cam'], roomHasOverview: ['r'], touch: ['cam', at], liveSession: ['r', at, at],
    zones: ['cam'], sessionRules: ['s'],
  }],
  [SupabaseCleanupRepo, {
    folders: ['faces'], files: ['faces', 'u'], existingOwners: ['faces', ['u']], referenced: ['faces', ['a.jpg']], remove: ['faces', ['a.jpg']],
  }],
  [SupabaseCoursesRepo, {
    remove: ['c'], isTeacher: ['u'], listAll: [], listByTeacher: ['u'], findById: ['c'],
    insert: [{ code: 'A', name: 'B', section: null, teacherId: 'u' }], update: ['c', { name: 'B' }], getRules: ['c'],
    saveRules: ['c', { lateAfterMin: 15, absentAfterMin: null, outOfRoomLimitMin: 15, maxMissed: null }],
  }],
  [SupabaseRosterRepo, {
    listCodes: ['c'], addedDates: ['c'], addCodes: ['c', ['66']], removeCode: ['c', '66'], removedCodes: ['c'], courseIdsOf: ['66'],
    removedCourseIds: ['66'], accountsByCodes: [['66']], faceEnrolledUserIds: [['u']], frontImageUrls: [['u'], 60],
  }],
  [SupabaseDoorRepo, {
    insertTrip: [{ sessionId: 's', userId: 'u', status: 'confirmed', outAt: at, confidence: null, imagePath: null }], openTripUserIds: ['s'],
    closeTrip: ['s', 'u', at, 'front'], restorePendingTrip: ['t', 'u'], demotePendingTrip: ['s', 'u'], unknownTripsBefore: [at], deleteTrips: [['t']],
    listTrips: ['s'], setBack: ['s', 't', at, 'x'], deleteTrip: ['s', 't'], identify: ['s', 't', 'u', 'keep'], courseTrips: ['c', day, day],
  }],
  [SupabaseEnrollmentRepo, {
    listByUser: ['u'], savePose: ['u', { pose: 'front', imagePath: 'a.jpg', embedding: [1], model: 'm' }], deleteByUser: ['u'],
    uploadImage: ['a.jpg', bytes, 'image/jpeg'], removeImages: [['a.jpg']], listImages: ['u'], verifiedEmbeddings: ['u', 'm', 0, 50], userExists: ['u'],
  }],
  [SupabaseExamsRepo, {
    listByCourse: ['c'], findById: ['s'], insert: [exam, ['u']], update: ['s', exam], setProctors: ['s', ['u']], remove: ['s'],
    findUsers: [['u']], listTeachers: [],
  }],
  [SupabaseLeaveRepo, {
    listEligibleSessions: ['u'], checkIns: [[{ sessionId: 's', studentId: 'u' }]], checkInOf: ['q', 't'], studentCanRequest: ['u', 's'],
    hasActiveRequest: ['u', 's'], createRequest: [{ ...leave, sessionId: 's', ocrText: '', ocrStatus: 'pending' }],
    createBatch: [{ ...leave, sessionIds: ['s', 't'] }], saveOcrResult: ['q', '', 'completed'], deleteRequest: ['q'],
    uploadEvidence: ['p', bytes, 'application/pdf'], deleteEvidence: ['p'], createAttachment: [{ requestId: 'q', ...leave }],
    reviewRequest: ['q', 't', 'approved', null], listByStudent: ['u'], listForTeacher: ['t'], failStaleOcr: [at],
    signedEvidenceUrl: ['q', 't', 'teacher'],
  }],
  [SupabaseLiveRepo, { session: ['s'], sessionsOnDate: [day], previousEndInRoom: ['r', at, at], logView: ['s', 'u', 'live'] }],
  [SupabaseReportsRepo, {
    getAttendanceReport: ['c', { kind: 'all', studentCode: '66' }, at, true], getExportSource: ['c', at], getStudentAttendanceSummary: ['66', at],
  }],
  [RoomsRepo, { list: [], findById: ['r'] }],
  [SupabaseSchedulesRepo, {
    listAll: [], listByCourse: ['c'], findById: ['x'], listByWeekday: [1], insert: [schedule], update: ['x', schedule], remove: ['x'],
    listOverrides: [['x'], day, day], listOverridesBetween: [day, day], listExamsBetween: [day, day], listClassSessionsOn: [day],
    listOverridesOnDate: [day], removeOverride: ['x', day],
    saveOverride: [{ scheduleId: 'x', onDate: day, cancelled: true, roomId: null, startTime: null, endTime: null }],
  }],
  [SupabaseSessionsRepo, {
    listByCourse: ['c', day, day], courseIdsInRange: [day, day], insert: [[session]], update: ['s', session], remove: [['s']],
    cancel: [['s'], at], restore: [['s']], withRecords: [['s']],
  }],
  [TimetablesRepo, {
    reset: ['u'], saved: ['u'], save: ['u', timetable], clearSchedules: [['c']], teachingRows: ['t'], courseCodes: [['c']], savedWith: [['A']],
    candidates: [['A']],
  }],
  [StudentStudiesService, { get: [{ id: 'u', studentId: '66' }] }, () => at],
  [UsersService, {
    ensureUser: [{ id: 'u', email: 'a@dpu.ac.th', fullName: null }], setConsent: ['u'], clearConsent: ['u'], setIdentity: ['u', 0.9],
  }, { adminEmails: ['a@dpu.ac.th'] }],
];

// แถวเดียวที่มีทุกช่องที่คำสั่งข้างบนอ่าน ใช้ตอบคำขอก่อนหน้าให้คำสั่งเดินไปถึงคำขอถัดไป
const course = { id: 'c', code: 'A', name: 'B', section: null, teacher_id: 't' };
const person = { id: 'u', student_id: '66', full_name: 'ก ข', role: 'teacher', email: 'a@dpu.ac.th' };
const slot = { weekday: 1, start_time: '09:00:00', end_time: '12:00:00' };
const row = {
  ...person, code: '66', name: '593', course_id: 'c', session_id: 's', user_id: 'u', student_code: '66', teacher_id: 't', position: 0,
  kind: 'exam', status: 'absent', on_date: day, starts_at: at, ends_at: at, late_after_min: 15, absent_after_min: null, out_of_room_limit_min: 15,
  ...slot, schedules: [slot],
  image_path: 'a.jpg', storage_path: 'a.jpg', path: 'a.jpg', signedURL: '/a', signedUrl: '/a', image_paths: { front: 'a.jpg' }, front_path: 'a.jpg',
  courses: course, rooms: { name: '593' }, users: person, sessions: { courses: course }, attendance: [], leave_requests: [], face_profiles: [], session_proctors: [],
};
const normal = (request: DbRequest) => {
  if (request.method === 'HEAD') return new Response(null, { headers: { 'content-range': '0-0/1' } });
  // ช่อง student_id ของตาราง users เป็นรหัสนักศึกษา ของตารางอื่นเป็นรหัสบัญชี
  const answer = request.path === 'users' ? row : { ...row, student_id: 'u' };
  return request.single ? answer : page([answer], request);
};

// คำสั่งที่ถามฐานข้อมูลมากกว่าหนึ่งครั้ง ที่เหลือถามครั้งเดียว
const asks: Record<string, number> = {
  'SupabaseAdminRepo.listVideoViews': 2, 'SupabaseAdminRepo.listUsers': 2, 'SupabaseAdminRepo.updateUserRole': 2, 'SupabaseAdminRepo.replaceZones': 5,
  'SupabaseAttendanceRepo.sessionContext': 2, 'SupabaseCoursesRepo.listAll': 2, 'SupabaseRosterRepo.frontImageUrls': 2, 'SupabaseDoorRepo.courseTrips': 2,
  'SupabaseEnrollmentRepo.verifiedEmbeddings': 2, 'SupabaseExamsRepo.insert': 3, 'SupabaseExamsRepo.setProctors': 2, 'SupabaseExamsRepo.remove': 2,
  'SupabaseLeaveRepo.listEligibleSessions': 3, 'SupabaseLeaveRepo.checkInOf': 2, 'SupabaseLeaveRepo.studentCanRequest': 3,
  'SupabaseLeaveRepo.signedEvidenceUrl': 5, 'SupabaseLiveRepo.session': 2, 'SupabaseLiveRepo.sessionsOnDate': 2,
  'SupabaseReportsRepo.getAttendanceReport': 11, 'SupabaseReportsRepo.getExportSource': 12, 'SupabaseReportsRepo.getStudentAttendanceSummary': 12,
  'SupabaseSchedulesRepo.listAll': 2, 'SupabaseSchedulesRepo.listByWeekday': 2, 'SupabaseSchedulesRepo.listOverridesBetween': 2,
  'SupabaseSchedulesRepo.listExamsBetween': 2, 'SupabaseSchedulesRepo.listClassSessionsOn': 2, 'SupabaseSessionsRepo.courseIdsInRange': 2,
  'StudentStudiesService.get': 2, 'UsersService.ensureUser': 3, 'UsersService.setConsent': 2,
};

// ฐานข้อมูลล่มต้องบอกว่าล่ม ถ้าตอบว่าไม่มีข้อมูล หน้าเว็บจะโชว์รายชื่อว่างหรือกล้องจะเช็กชื่อผิด
describe.each(repos)('ฐานข้อมูลล่ม: %o', (Repo, calls, dep) => {
  it('ใส่ครบทุกคำสั่ง', () => {
    const methods = Object.getOwnPropertyNames(Repo.prototype).filter((name) => name !== 'constructor');
    const inner = ['withCameras', 'writeZones', 'courseIds', 'listSlots', 'list', 'load', 'examToday'];
    expect(methods.filter((name) => !(name in calls) && !inner.includes(name))).toEqual([]);
  });

  // ล้มทีละคำขอ คำขอก่อนหน้าตอบปกติ ไม่งั้นจะเห็นแค่ว่าคำขอแรกถูกเช็ก
  it.each(Object.entries(calls))('%s', async (method, args) => {
    const run = (failAt: number) => {
      const { db, requests } = fakeDb((request) => (requests.length === failAt ? dbFails() : normal(request)));
      const repo = new Repo(db, dep as never) as Record<string, (...args: unknown[]) => Promise<unknown>>;
      return { requests, result: repo[method](...args) };
    };
    const healthy = run(0);
    await healthy.result;
    expect(healthy.requests).toHaveLength(asks[`${Repo.name}.${method}`] ?? 1);
    for (let nth = 1; nth <= healthy.requests.length; nth += 1) {
      await expect(run(nth).result, `คำขอที่ ${nth} ล้ม`).rejects.toMatchObject({ code: 'DB_UNAVAILABLE' });
    }
  });
});
