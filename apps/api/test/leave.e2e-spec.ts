import { extractLeaveDraft } from '../src/leave/leave-draft.js';
import type {
  CanActivate,
  ExecutionContext,
  INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { RolesGuard } from './../src/auth/roles.guard.js';
import { EnvelopeInterceptor } from './../src/common/envelope.interceptor.js';
import { HttpExceptionFilter } from './../src/common/http-exception.filter.js';
import { CLOCK } from './../src/common/clock.js';
import { LeaveOcrClient } from './../src/leave/leave-ocr.client.js';
import { NoticeQueue } from '../src/notices/notice-queue.js';
import { LeaveController } from './../src/leave/leave.controller.js';
import { PreviewLimitGuard, SubmitLimitGuard } from './../src/leave/preview-limit.guard.js';
import {
  LEAVE_REPO,
  type CheckIn,
  type LeaveRepo,
  type LeaveBatchInput,
  type LeaveRequestInput,
  type LeaveRequestView,
  type LeaveSessionOption,
} from './../src/leave/leave.repo.js';
import { LeaveService } from './../src/leave/leave.service.js';

const SESSION: LeaveSessionOption = {
  id: '11111111-1111-4111-8111-111111111111',
  courseId: 'course-1',
  courseCode: 'CS101',
  courseName: 'พื้นฐานการเขียนโปรแกรม',
  section: '1',
  kind: 'class',
  title: null,
  onDate: '2026-10-28',
  startsAt: '2026-10-28T02:00:00.000Z',
  endsAt: '2026-10-28T05:00:00.000Z',
  roomName: 'LAB 1',
  cancelled: false,
};

const NEXT_SESSION: LeaveSessionOption = {
  ...SESSION,
  id: '11111111-1111-4111-8111-111111111112',
  onDate: '2026-10-29',
  startsAt: '2026-10-29T02:00:00.000Z',
  endsAt: '2026-10-29T05:00:00.000Z',
};

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);

class FakeAuth implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string>; user?: unknown }>();
    const role = req.headers['x-role'] as 'student' | 'teacher' | 'admin';
    req.user = {
      id: req.headers['x-user'] ?? `${role}-user`,
      email: `${role}@dpu.ac.th`,
      fullName: role === 'student' ? 'นักศึกษา ทดสอบ' : 'อาจารย์ ทดสอบ',
      role,
      studentId: role === 'student' || role === 'admin' ? '66000001' : null,
      pdpaConsentAt: null,
      identityVerifiedAt: null,
    };
    return true;
  }
}

class MemoryLeaveRepo implements LeaveRepo {
  requests: LeaveRequestView[] = [];
  attendance = new Map<string, string>();

  async listEligibleSessions() {
    return [SESSION];
  }

  async checkIns(pairs: { sessionId: string; studentId: string }[]) {
    return pairs.flatMap(({ sessionId, studentId }): CheckIn[] => {
      const status = this.attendance.get(`${sessionId}:${studentId}`);
      return status === 'present' || status === 'late' ? [{ sessionId, studentId, status, firstSeenAt: '2026-10-28T02:03:00.000Z' }] : [];
    });
  }

  async checkInOf(requestId: string) {
    const item = this.requests.find(({ id }) => id === requestId);
    return item ? (await this.checkIns([{ sessionId: item.sessionId, studentId: item.student.id }]))[0] ?? null : null;
  }

  async studentCanRequest(_studentId: string, sessionId: string) {
    return sessionId === SESSION.id || sessionId === NEXT_SESSION.id;
  }

  async hasActiveRequest(_studentId: string, sessionId: string) {
    return this.requests.some(
      (item) => item.sessionId === sessionId && item.status !== 'rejected',
    );
  }

  async createBatch(input: LeaveBatchInput) {
    return Promise.all(input.sessionIds.map(async sessionId => {
      const request = await this.createRequest({ ...input, sessionId, ocrText: '', ocrStatus: 'pending' });
      await this.createAttachment({ ...input, requestId: request.id });
      return request;
    }));
  }

  async createRequest(input: LeaveRequestInput) {
    // เหมือน partial unique index: คำขอที่ถูกปฏิเสธไม่นับว่าซ้ำ
    if (
      this.requests.some(
        (item) => item.sessionId === input.sessionId && item.status !== 'rejected',
      )
    ) {
      throw new Error('LEAVE_REQUEST_DUPLICATE');
    }
    const id = `22222222-2222-4222-8222-${String(222222222222 + this.requests.length)}`;
    this.requests.push({
      id,
      sessionId: input.sessionId,
      session: input.sessionId === NEXT_SESSION.id ? NEXT_SESSION : SESSION,
      student: {
        id: input.studentId,
        studentId: '66000001',
        fullName: 'นักศึกษา ทดสอบ',
      },
      reason: input.reason,
      documentDetails: input.documentDetails,
      status: 'pending',
      ocrText: input.ocrText,
      ocrStatus: input.ocrStatus,
      reviewedBy: null,
      reviewedAt: null,
      reviewNote: null,
      createdAt: '2026-10-28T01:00:00.000Z',
      attachments: [],
    });
    return { id };
  }

  async saveOcrResult(id: string, ocrText: string, ocrStatus: 'completed' | 'failed') {
    const item = this.requests.find((value) => value.id === id && value.ocrStatus === 'pending');
    if (item) Object.assign(item, { ocrText, ocrStatus });
  }

  async deleteRequest(id: string) {
    this.requests = this.requests.filter((item) => item.id !== id);
  }

  async failStaleOcr() {}
  async uploadEvidence() {}
  async deleteEvidence() {}

  async createAttachment(input: {
    requestId: string;
    path: string;
    fileName: string;
    mime: string;
    size: number;
  }) {
    const item = this.requests.find(
      (requestItem) => requestItem.id === input.requestId,
    );
    if (item)
      item.attachments.push({
        fileName: input.fileName,
        mime: input.mime,
        size: input.size,
      });
  }

  async reviewRequest(
    requestId: string,
    teacherId: string,
    decision: 'approved' | 'rejected',
    reviewNote: string | null,
  ) {
    const item = this.requests.find(
      (requestItem) => requestItem.id === requestId,
    );
    if (!item) throw new Error('LEAVE_REQUEST_NOT_FOUND');
    if (teacherId !== 'teacher-user')
      throw new Error('LEAVE_REQUEST_FORBIDDEN');
    if (item.status === 'approved' || item.status === decision)
      throw new Error('LEAVE_REQUEST_NOT_PENDING');
    item.status = decision;
    item.reviewedBy = teacherId;
    item.reviewedAt = '2026-10-28T03:00:00.000Z';
    item.reviewNote = reviewNote;
    if (decision === 'approved')
      this.attendance.set(`${item.sessionId}:${item.student.id}`, 'leave');
  }

  async listByStudent(studentId: string) {
    return this.requests.filter((item) => item.student.id === studentId);
  }

  async listForTeacher(_teacherId: string, status?: 'pending') {
    return this.requests.filter((request) => !status || request.status === status);
  }

  async signedEvidenceUrl(
    requestId: string,
    userId: string,
    role: 'student' | 'teacher',
  ) {
    const item = this.requests.find(
      (requestItem) => requestItem.id === requestId,
    );
    if (!item) throw new Error('LEAVE_REQUEST_NOT_FOUND');
    if (role === 'student' && item.student.id !== userId)
      throw new Error('LEAVE_REQUEST_FORBIDDEN');
    if (role === 'teacher' && userId !== 'teacher-user')
      throw new Error('LEAVE_REQUEST_FORBIDDEN');
    if (!item.attachments.length) throw new Error('EVIDENCE_NOT_FOUND');
    return 'https://example.test/signed-evidence';
  }
}

const OWN_LEAVE = 'ใบลาป่วย\nนักศึกษา ทดสอบ';

describe('ระบบลา (e2e)', () => {
  let app: INestApplication<App>;
  let repo: MemoryLeaveRepo;
  let ocrText: string;

  beforeEach(async () => {
    repo = new MemoryLeaveRepo();
    ocrText = OWN_LEAVE;
    const moduleRef = await Test.createTestingModule({
      controllers: [LeaveController],
      providers: [
        LeaveService,
        PreviewLimitGuard,
        SubmitLimitGuard,
        { provide: CLOCK, useValue: () => new Date() },
        { provide: LEAVE_REPO, useValue: repo },
        { provide: NoticeQueue, useValue: { leaveReviewed: async () => {} } },
        {
          provide: LeaveOcrClient,
          useValue: {
            readLeaveDocument: async () => ({
              lines: [{ text: ocrText, score: null }],
            }),
          },
        },
        { provide: APP_GUARD, useClass: FakeAuth },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalInterceptors(new EnvelopeInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('ใบลาของคนอื่นส่งไม่ได้ เปลี่ยนเป็นใบของตัวเองแล้วส่งได้', async () => {
    const submit = (evidence: Buffer) => request(app.getHttpServer()).post('/leave-requests').set('x-role', 'student')
      .field('sessionId', SESSION.id).field('reason', 'ลาป่วย')
      .attach('evidence', evidence, { filename: 'leave.png', contentType: 'image/png' });
    ocrText = 'ใบรับรองแพทย์\nนายมานะ รักเรียน\nควรหยุดพัก 1 วัน';
    await submit(PNG).expect(403).expect((res) => {
      expect(res.body.error.code).toBe('LEAVE_NAME_MISMATCH');
      expect(res.body.error.message).toContain('มานะ รักเรียน');
    });
    expect(repo.requests).toHaveLength(0);
    ocrText = OWN_LEAVE;
    await submit(Buffer.concat([PNG, Buffer.from([1])])).expect(201);
    expect(repo.requests).toHaveLength(1);
  });

  it('แอดมินเปิดดูหรือตรวจใบลาไม่ได้', async () => {
    const server = app.getHttpServer();
    await request(server).post('/leave-requests').set('x-role', 'student')
      .field('sessionId', SESSION.id).field('reason', 'ลาป่วย')
      .attach('evidence', PNG, { filename: 'leave.png', contentType: 'image/png' }).expect(201);
    const requestId = repo.requests[0].id;
    for (const path of ['mine', 'review', 'pending', `${requestId}/evidence`]) {
      await request(server).get(`/leave-requests/${path}`).set('x-role', 'admin').expect(403);
    }
    await request(server).post(`/leave-requests/${requestId}/review`).set('x-role', 'admin')
      .send({ decision: 'approved' }).expect(403);
    expect(repo.requests[0].status).toBe('pending');
  });

  it('รับหลักฐาน 25 MB ทั้งอ่านร่างและยื่นลา', async () => {
    const evidence = Buffer.alloc(25 * 1024 * 1024);
    PNG.copy(evidence);
    for (const path of ['/leave-requests/preview', '/leave-requests']) {
      await request(app.getHttpServer()).post(path).set('x-role', 'student')
        .field('sessionId', SESSION.id).field('reason', 'ลาป่วย')
        .attach('evidence', evidence, { filename: 'leave.png', contentType: 'image/png' })
        .expect(path.endsWith('preview') ? 200 : 201);
    }
    expect(repo.requests).toHaveLength(1);
  });

  it('เก็บชื่อไฟล์ภาษาไทยให้ถูกต้อง', async () => {
    await request(app.getHttpServer()).post('/leave-requests').set('x-role', 'student')
      .field('sessionId', SESSION.id).field('reason', 'ลาป่วย')
      .attach('evidence', PNG, { filename: 'ใบรับรองแพทย์.png', contentType: 'image/png' })
      .expect(201);
    expect(repo.requests[0].attachments[0].fileName).toBe('ใบรับรองแพทย์.png');
  });

  // แอปส่งชื่อในช่องของไฟล์เป็นรหัส %E0… หรือชื่อไฟล์ชั่วคราว จึงแนบชื่อที่นักศึกษาเห็นมาด้วย
  it.each([
    ['ใบรับรอง แพทย์.png', 'ใบรับรอง แพทย์.png'],
    ['../../etc/ใบลา.png', 'ใบลา.png'],
    ['ใบ\u0000ลา\u202Egnp.png', 'ใบลาgnp.png'],
    [`${'ก'.repeat(300)}.png`, `${'ก'.repeat(251)}.png`],
    ['   ', 'document-1.png'],
  ])('ใช้ชื่อไฟล์ที่แอปบอกมา (%j)', async (fileName, saved) => {
    await request(app.getHttpServer()).post('/leave-requests').set('x-role', 'student')
      .field('sessionId', SESSION.id).field('reason', 'ลาป่วย').field('fileName', fileName)
      .attach('evidence', PNG, { filename: 'document-1.png', contentType: 'image/png' })
      .expect(201);
    expect(repo.requests[0].attachments[0].fileName).toBe(saved);
  });

  it('ยื่นลาสองวันในคำขอเดียวและปฏิเสธทั้งชุดเมื่อมีคาบซ้ำ', async () => {
    const submit = () => request(app.getHttpServer()).post('/leave-requests')
      .set('x-role', 'student').field('sessionIds', JSON.stringify([SESSION.id, NEXT_SESSION.id]))
      .field('reason', 'ลาป่วย')
      .attach('evidence', PNG, { filename: 'leave.png', contentType: 'image/png' });

    const response = await submit().expect(201);
    expect(response.body.data.requestIds).toEqual(repo.requests.map(item => item.id));
    expect(repo.requests.map(item => item.session.onDate)).toEqual([SESSION.onDate, NEXT_SESSION.onDate]);
    expect(repo.requests.every(item => item.attachments.length === 1)).toBe(true);
    expect(repo.requests.every(item => item.ocrStatus === 'completed' && item.ocrText === OWN_LEAVE)).toBe(true);
    await submit().expect(409);
    expect(repo.requests).toHaveLength(2);
  });

  it('ยื่นคาบเดิมซ้ำได้ 409 แต่ยื่นใหม่ได้หลังถูกปฏิเสธ', async () => {
    const server = app.getHttpServer();
    const submit = () =>
      request(server).post('/leave-requests').set('x-role', 'student')
        .field('sessionId', SESSION.id).field('reason', 'ลาป่วย')
        .attach('evidence', PNG, { filename: 'leave.png', contentType: 'image/png' });
    await submit().expect(201);
    await submit().expect(409);
    await request(server).post(`/leave-requests/${repo.requests[0].id}/review`)
      .set('x-role', 'teacher').send({ decision: 'rejected' }).expect(200);
    await submit().expect(201);
    expect(repo.requests).toHaveLength(2);
  });

  it('ยื่นลาเกิน 10 ครั้งต่อนาทีได้ 429 แม้ชน 409', async () => {
    const server = app.getHttpServer();
    const submit = () =>
      request(server).post('/leave-requests').set('x-role', 'student').set('x-user', 'limit-s')
        .field('sessionId', SESSION.id).field('reason', 'ลาป่วย')
        .attach('evidence', PNG, { filename: 'leave.png', contentType: 'image/png' });
    await submit().expect(201);
    for (let i = 0; i < 9; i++) await submit().expect(409);
    await submit().expect(429);
  });

  it('ปฏิเสธหลักฐานเกิน 25 MB ทั้งอ่านร่างและยื่นลา', async () => {
    for (const path of ['/leave-requests/preview', '/leave-requests']) {
      await request(app.getHttpServer()).post(path).set('x-role', 'student')
        .field('sessionId', SESSION.id).field('reason', 'ลาป่วย')
        .attach('evidence', Buffer.alloc(25 * 1024 * 1024 + 1), { filename: 'leave.png', contentType: 'image/png' })
        .expect(413)
        .expect((res) => {
          expect(res.body.error.code).toBe('EVIDENCE_TOO_LARGE');
          expect(res.body.error.message).toBe('ไฟล์หลักฐานใหญ่เกิน 25 MB');
        });
    }
    expect(repo.requests).toHaveLength(0);
  });

  it('อ่านร่างจนเต็มเพดานแล้วยังกดยื่นลาได้ เพราะนับแยกกัน', async () => {
    const server = app.getHttpServer();
    const user = 'limit-both';
    for (let i = 0; i < 10; i++) {
      await request(server).post('/leave-requests/preview').set('x-role', 'student').set('x-user', user)
        .field('sessionId', SESSION.id)
        .attach('evidence', PNG, { filename: 'leave.png', contentType: 'image/png' })
        .expect(200);
    }
    await request(server).post('/leave-requests').set('x-role', 'student').set('x-user', user)
      .field('sessionId', SESSION.id).field('reason', 'ลาป่วย')
      .attach('evidence', PNG, { filename: 'leave.png', contentType: 'image/png' })
      .expect(201);
  });

  it('อ่านร่างเกิน 10 ครั้งต่อนาทีได้ 429 แยกตามผู้ใช้', async () => {
    const server = app.getHttpServer();
    const preview = (user: string) =>
      request(server)
        .post('/leave-requests/preview')
        .set('x-role', 'student')
        .set('x-user', user)
        .field('sessionId', SESSION.id)
        .attach('evidence', PNG, { filename: 'leave.png', contentType: 'image/png' });
    for (let i = 0; i < 10; i++) await preview('limit-a').expect(200);
    await preview('limit-a').expect(429);
    await preview('limit-b').expect(200);
  });

  it('นักศึกษาเลือกคาบ ยื่นหลักฐาน และอาจารย์อนุมัติจน attendance เป็น leave', async () => {
    const server = app.getHttpServer();
    await request(server)
      .post('/leave-requests/preview')
      .set('x-role', 'student')
      .field('sessionId', SESSION.id)
      .attach('evidence', PNG, {
        filename: 'leave.png',
        contentType: 'image/png',
      })
      .expect(200)
      .expect({
        data: {
          text: OWN_LEAVE,
          ...extractLeaveDraft(OWN_LEAVE),
          nameCheck: 'match',
          documentName: null,
          warnings: [],
        },
      });
    expect(repo.requests).toEqual([]);

    await request(server)
      .post('/leave-requests/preview')
      .set('x-role', 'teacher')
      .field('sessionId', SESSION.id)
      .attach('evidence', PNG, {
        filename: 'leave.png',
        contentType: 'image/png',
      })
      .expect(403);

    await request(server)
      .get('/leave-requests/sessions')
      .set('x-role', 'student')
      .expect(200)
      .expect({ data: [SESSION] });

    const submitted = await request(server)
      .post('/leave-requests')
      .set('x-role', 'student')
      .field('sessionId', SESSION.id)
      .field('reason', 'ไข้สูง')
      .field('documentDetails', JSON.stringify({ facility: 'คลินิกทดสอบ', documentDate: '2026-11-08', leaveStartDate: '2026-11-08', leaveEndDate: '2026-11-09' }))
      .attach('evidence', PNG, {
        filename: 'leave.png',
        contentType: 'image/png',
      })
      .expect(201);
    expect(submitted.body.data).toMatchObject({
      id: '22222222-2222-4222-8222-222222222222',
      status: 'pending',
      ocrStatus: 'completed',
    });

    const mine = await request(server)
      .get('/leave-requests/mine')
      .set('x-role', 'student')
      .expect(200);
    expect(mine.body.data[0]).toMatchObject({
      reason: 'ไข้สูง',
      documentDetails: { facility: 'คลินิกทดสอบ', documentDate: '2026-11-08', leaveStartDate: '2026-11-08', leaveEndDate: '2026-11-09' },
      ocrText: OWN_LEAVE,
      session: { courseCode: 'CS101', roomName: 'LAB 1' },
      attachments: [{ fileName: 'leave.png', mime: 'image/png' }],
    });

    const pending = await request(server)
      .get('/leave-requests/pending')
      .set('x-role', 'teacher')
      .expect(200);
    expect(pending.body.data).toHaveLength(1);
    expect(pending.body.data[0]).toMatchObject({
      id: '22222222-2222-4222-8222-222222222222',
      status: 'pending',
      reason: 'ไข้สูง',
      documentDetails: { facility: 'คลินิกทดสอบ', documentDate: '2026-11-08', leaveStartDate: '2026-11-08', leaveEndDate: '2026-11-09' },
      student: { studentId: '66000001' },
    });

    await request(server)
      .get('/leave-requests/22222222-2222-4222-8222-222222222222/evidence')
      .set('x-role', 'student')
      .expect(200)
      .expect({ data: { url: 'https://example.test/signed-evidence' } });

    await request(server)
      .post('/leave-requests/22222222-2222-4222-8222-222222222222/review')
      .set('x-role', 'teacher')
      .send({ decision: 'approved', reviewNote: 'หลักฐานครบ' })
      .expect(200)
      .expect({
        data: {
          id: '22222222-2222-4222-8222-222222222222',
          status: 'approved',
        },
      });
    expect(repo.attendance.get(`${SESSION.id}:student-user`)).toBe('leave');

    await request(server)
      .get('/leave-requests/pending')
      .set('x-role', 'teacher')
      .expect(200)
      .expect({ data: [] });
  });

  it('อนุมัติแล้วเปลี่ยนกลับไม่ได้ แต่ที่ปฏิเสธไว้เปลี่ยนเป็นอนุมัติได้', async () => {
    const server = app.getHttpServer();
    await request(server).post('/leave-requests').set('x-role', 'student')
      .field('sessionId', SESSION.id).field('reason', 'sick')
      .attach('evidence', PNG, { filename: 'leave.png', contentType: 'image/png' })
      .expect(201);

    const review = (decision: 'approved' | 'rejected') => request(server)
      .post(`/leave-requests/${repo.requests[0].id}/review`).set('x-role', 'teacher')
      .send({ decision });
    const key = `${SESSION.id}:student-user`;
    await review('rejected').expect(200);
    expect(repo.attendance.has(key)).toBe(false);
    await review('approved').expect(200);
    expect(repo.attendance.get(key)).toBe('leave');
    await review('rejected').expect(409);
    expect(repo.attendance.get(key)).toBe('leave');
  });

  it('เช็กชื่อแล้วขอลาไม่ได้ ส่งไว้ก่อนแล้วมาเรียน อาจารย์เห็นและต้องยืนยันก่อนอนุมัติ', async () => {
    const server = app.getHttpServer();
    const submit = (sessionId: string) => request(server).post('/leave-requests').set('x-role', 'student')
      .field('sessionId', sessionId).field('reason', 'sick')
      .attach('evidence', PNG, { filename: 'leave.png', contentType: 'image/png' });
    const key = `${SESSION.id}:student-user`;
    await submit(SESSION.id).expect(201);
    repo.attendance.set(key, 'present');
    repo.attendance.set(`${NEXT_SESSION.id}:student-user`, 'late');
    const refused = await submit(NEXT_SESSION.id).expect(409);
    expect(refused.body.error.code).toBe('ALREADY_CHECKED_IN');

    const { body } = await request(server).get('/leave-requests/pending').set('x-role', 'teacher').expect(200);
    expect(body.data[0].checkIn).toMatchObject({ status: 'present', firstSeenAt: '2026-10-28T02:03:00.000Z' });
    const approve = (more = {}) => request(server).post(`/leave-requests/${body.data[0].id}/review`).set('x-role', 'teacher')
      .send({ decision: 'approved', ...more });
    await approve().expect(409);
    expect(repo.attendance.get(key)).toBe('present');
    await approve({ replaceCheckIn: true }).expect(200);
    expect(repo.attendance.get(key)).toBe('leave');
  });

  it('อาจารย์ปฏิเสธคำขอโดยไม่เปลี่ยน attendance', async () => {
    const server = app.getHttpServer();
    await request(server)
      .post('/leave-requests')
      .set('x-role', 'student')
      .field('sessionId', SESSION.id)
      .field('reason', 'หลักฐานไม่ครบ')
      .attach('evidence', PNG, {
        filename: 'leave.png',
        contentType: 'image/png',
      })
      .expect(201);

    const attendanceKey = `${SESSION.id}:student-user`;
    repo.attendance.set(attendanceKey, 'absent');

    await request(server)
      .post('/leave-requests/22222222-2222-4222-8222-222222222222/review')
      .set('x-role', 'teacher')
      .send({ decision: 'rejected', reviewNote: 'หลักฐานไม่เพียงพอ' })
      .expect(200)
      .expect({
        data: {
          id: '22222222-2222-4222-8222-222222222222',
          status: 'rejected',
        },
      });

    expect(repo.attendance.get(attendanceKey)).toBe('absent');
  });

  it('ปฏิเสธแอดมินที่มีรหัสนักศึกษาจาก API ระบบลา', async () => {
    const server = app.getHttpServer();
    for (const path of ['sessions', 'mine', 'review', 'pending']) {
      await request(server).get(`/leave-requests/${path}`).set('x-role', 'admin').expect(403);
    }
    for (const path of ['/leave-requests', '/leave-requests/preview']) {
      await request(server).post(path).set('x-role', 'admin')
        .field('sessionId', SESSION.id).field('reason', 'ทดสอบ')
        .attach('evidence', PNG, { filename: 'leave.png', contentType: 'image/png' }).expect(403);
    }
    await request(server).post('/leave-requests/22222222-2222-4222-8222-222222222222/review')
      .set('x-role', 'admin').send({ decision: 'approved' }).expect(403);
  });

  it('ป้องกัน role ผิด, session ที่ไม่ได้ลงทะเบียน และ decision ที่ไม่รองรับ', async () => {
    const server = app.getHttpServer();
    await request(server)
      .get('/leave-requests/sessions')
      .set('x-role', 'teacher')
      .expect(403);
    await request(server)
      .post('/leave-requests')
      .set('x-role', 'student')
      .field('sessionId', '99999999-9999-4999-8999-999999999999')
      .field('reason', 'ป่วย')
      .attach('evidence', PNG, {
        filename: 'leave.png',
        contentType: 'image/png',
      })
      .expect(404);
    await request(server)
      .post('/leave-requests/not-found/review')
      .set('x-role', 'teacher')
      .send({ decision: 'waiting' })
      .expect(400)
      .expect({
        error: {
          code: 'BAD_REQUEST',
          message: 'decision ต้องเป็น approved หรือ rejected',
        },
      });
  });

  it('ป้องกันคำขอซ้ำ อาจารย์คนอื่น และการตรวจซ้ำ', async () => {
    const server = app.getHttpServer();
    const submit = () =>
      request(server)
        .post('/leave-requests')
        .set('x-role', 'student')
        .field('sessionId', SESSION.id)
        .field('reason', 'ป่วย')
        .attach('evidence', PNG, {
          filename: 'leave.png',
          contentType: 'image/png',
        });
    await submit().expect(201);
    await submit().expect(409);

    const reviewPath =
      '/leave-requests/22222222-2222-4222-8222-222222222222/review';
    await request(server)
      .post(reviewPath)
      .set('x-role', 'teacher')
      .set('x-user', 'other-teacher')
      .send({ decision: 'approved' })
      .expect(403);
    await request(server)
      .post(reviewPath)
      .set('x-role', 'teacher')
      .send({ decision: 'rejected' })
      .expect(200);
    await request(server)
      .post(reviewPath)
      .set('x-role', 'teacher')
      .send({ decision: 'rejected' })
      .expect(409);
  });
});
