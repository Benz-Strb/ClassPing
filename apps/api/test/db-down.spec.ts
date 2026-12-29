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
import { RoomsRepo } from '../src/rooms/rooms.repo.js';
import { SupabaseSchedulesRepo } from '../src/schedules/schedules.repo.js';
import { SupabaseSessionsRepo } from '../src/sessions/sessions.repo.js';
import { TimetablesRepo } from '../src/timetables/timetables.repo.js';
import { dbFails, fakeDb } from './fixtures/fake-db.js';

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
const timetable = { rows: [], savedAt: day, expiresAt: day, identity: null, ownershipProof: null } as unknown as Parameters<TimetablesRepo['save']>[1];

// ทุกคำสั่งของทุกไฟล์ที่คุยกับฐานข้อมูล ชื่อคำสั่งกับค่าที่ส่ง
const repos: [new (db: SupabaseClient) => object, Record<string, unknown[]>][] = [
  [SupabaseAdminRepo, {
    listVideoViews: [day, day], listUsers: [], findUser: ['u'], countTaughtCourses: ['u'], updateUserRole: ['u', 'teacher'],
    listRooms: [], importRooms: [['593']], createRoom: ['593'], listCameras: [], replaceZones: ['cam', { restPreset: null, zones: [] }],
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
    saveRules: ['c', { lateAfterMin: 15, absentAfterMin: null, outOfRoomLimitMin: 15 }],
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
    signedEvidenceUrl: ['q', 'u', 'student'],
  }],
  [SupabaseLiveRepo, { session: ['s'], sessionsOnDate: [day], previousEndInRoom: ['r', at, at], logView: ['s', 'u', 'live'] }],
  [RoomsRepo, { list: [], findById: ['r'] }],
  [SupabaseSchedulesRepo, {
    listAll: [], listByCourse: ['c'], findById: ['x'], listByWeekday: [1], insert: [schedule], update: ['x', schedule], remove: ['x'],
    listOverrides: [['x'], day, day], listOverridesBetween: [day, day], listExamsBetween: [day, day], listClassSessionsOn: [day],
    listOverridesOnDate: [day], removeOverride: ['x', day],
    saveOverride: [{ scheduleId: 'x', onDate: day, cancelled: true, roomId: null, startTime: null, endTime: null }],
  }],
  [SupabaseSessionsRepo, {
    listByCourse: ['c', day, day], courseIdsInRange: [day, day], insert: [[session]], update: ['s', session], remove: [['s']],
    cancel: [['s'], at], restore: [['s']], withLeaveRequests: [['s']],
  }],
  [TimetablesRepo, {
    reset: ['u'], saved: ['u'], save: ['u', timetable], clearSchedules: [['c']], teachingRows: ['t'], courseCodes: [['c']], savedWith: [['A']],
    candidates: [['A']],
  }],
];

// ฐานข้อมูลล่มต้องบอกว่าล่ม ถ้าตอบว่าไม่มีข้อมูล หน้าเว็บจะโชว์รายชื่อว่างหรือกล้องจะเช็กชื่อผิด
describe.each(repos)('ฐานข้อมูลล่ม: %o', (Repo, calls) => {
  it('ใส่ครบทุกคำสั่ง', () => {
    const methods = Object.getOwnPropertyNames(Repo.prototype).filter((name) => name !== 'constructor');
    const inner = ['withCameras', 'writeZones', 'courseIds', 'listSlots', 'list'];
    expect(methods.filter((name) => !(name in calls) && !inner.includes(name))).toEqual([]);
  });

  it.each(Object.entries(calls))('%s', async (method, args) => {
    const { db, requests } = fakeDb(() => dbFails());
    const repo = new Repo(db) as Record<string, (...args: unknown[]) => Promise<unknown>>;
    await expect(repo[method](...args)).rejects.toMatchObject({ code: 'DB_UNAVAILABLE' });
    expect(requests.length).toBeGreaterThan(0);
  });
});
