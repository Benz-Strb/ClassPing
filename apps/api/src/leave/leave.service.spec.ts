import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../common/app-error.js';
import { FAR_PHOTO, type LeaveOcrClient, type LeaveOcrResult } from './leave-ocr.client.js';
import type { AppUser } from '../users/users.service.js';
import { LeaveController } from './leave.controller.js';
import type { CheckIn, LeaveRepo, LeaveSessionOption } from './leave.repo.js';
import { nameMismatchMessage, NOT_LEAVE } from './leave-check.js';
import { extractLeaveDraft, documentDetailsSchema } from './leave-draft.js';
import { evidenceName, LeaveService } from './leave.service.js';
import { PreviewLimitGuard, SubmitLimitGuard } from './preview-limit.guard.js';

const student: AppUser = {
  id: 'student-user',
  email: 'student@dpu.ac.th',
  fullName: 'นักศึกษา ทดสอบ',
  role: 'student',
  studentId: '66000001',
  pdpaConsentAt: null,
  identityVerifiedAt: null,
};

const SESSION_ID = '11111111-1111-4111-8111-111111111111';

const teacher: AppUser = {
  ...student,
  id: 'teacher-user',
  role: 'teacher',
  studentId: null,
};

const session: LeaveSessionOption = {
  id: SESSION_ID,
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

const OWN_LEAVE = 'ใบลาป่วย\nนักศึกษา ทดสอบ';

function setup() {
  const repo = {
    listEligibleSessions: vi.fn(async () => [session]),
    studentCanRequest: vi.fn(async () => true),
    hasActiveRequest: vi.fn(async () => false),
    createRequest: vi.fn(async () => ({ id: 'leave-1' })),
    createBatch: vi.fn(async () => [{ id: 'leave-1' }, { id: 'leave-2' }]),
    deleteRequest: vi.fn(async () => undefined),
    saveOcrResult: vi.fn(async () => undefined),
    failStaleOcr: vi.fn(async () => undefined),
    uploadEvidence: vi.fn(async () => undefined),
    deleteEvidence: vi.fn(async () => undefined),
    createAttachment: vi.fn(async () => undefined),
    reviewRequest: vi.fn(async () => undefined),
    listByStudent: vi.fn(async () => []),
    listForTeacher: vi.fn(async () => []),
    checkIns: vi.fn(async (): Promise<CheckIn[]> => []),
    checkInOf: vi.fn(async (): Promise<CheckIn | null> => null),
    signedEvidenceUrl: vi.fn(async () => 'https://example.test/evidence'),
  } satisfies LeaveRepo;
  const ocr = {
    readLeaveDocument: vi.fn(async (): Promise<LeaveOcrResult> => ({
      lines: [{ text: OWN_LEAVE, score: null }],
    })),
  };
  const notices = { leaveReviewed: vi.fn(async () => {}) };
  return {
    repo,
    ocr,
    notices,
    service: new LeaveService(repo, ocr as unknown as LeaveOcrClient, notices),
  };
}

const evidence = {
  buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
  mimetype: 'image/png',
  originalname: 'leave.png',
  size: 9,
};

describe('LeaveService', () => {
  it('uploads evidence once for multiple sessions', async () => {
    const { service, repo, ocr } = setup();
    const ids = [SESSION_ID, '22222222-2222-4222-8222-222222222222'];
    const buffer = Buffer.from('%PDF-test');
    const evidence = { buffer, mimetype: 'application/pdf', originalname: 'leave.pdf', size: buffer.length };
    await expect(service.submit(student, ids, 'ป่วย', evidence))
      .resolves.toMatchObject({ requestIds: ['leave-1', 'leave-2'] });
    expect(repo.uploadEvidence).toHaveBeenCalledTimes(1);
    expect(repo.createBatch).toHaveBeenCalledTimes(1);
    expect(repo.saveOcrResult.mock.calls).toEqual([['leave-1', OWN_LEAVE, 'completed'], ['leave-2', OWN_LEAVE, 'completed']]);
    expect(ocr.readLeaveDocument).toHaveBeenCalledTimes(1);
  });

  it('ลาหลายคาบแล้วเขียนข้อความที่อ่านไว้ไม่สำเร็จ อ่านใหม่เบื้องหลัง คำขอไม่หาย', async () => {
    const { service, repo, ocr } = setup();
    repo.saveOcrResult.mockRejectedValueOnce(new Error('db down'));
    await expect(service.submit(student, [SESSION_ID, '22222222-2222-4222-8222-222222222222'], 'ป่วย', evidence))
      .resolves.toMatchObject({ requestIds: ['leave-1', 'leave-2'], ocrStatus: 'pending' });
    await vi.waitFor(() => expect(repo.saveOcrResult).toHaveBeenCalledTimes(4));
    expect(ocr.readLeaveDocument).toHaveBeenCalledTimes(2);
    expect(repo.deleteEvidence).not.toHaveBeenCalled();
  });

  it.each(['admin', 'teacher'] as const)('ปฏิเสธ %s แม้มีรหัสนักศึกษา', async (role) => {
    const { service, repo, ocr } = setup();
    const user = { ...student, role };
    expect(() => service.listSessions(user)).toThrow('ดูคาบเรียนได้เฉพาะบัญชีนักศึกษา');
    expect(() => service.listMine(user)).toThrow('ดูคำขอลาได้เฉพาะบัญชีนักศึกษา');
    await expect(service.preview(user, SESSION_ID, evidence)).rejects.toMatchObject({ status: 403 });
    await expect(service.submit(user, SESSION_ID, 'ทดสอบ', evidence)).rejects.toMatchObject({ status: 403 });
    expect(repo.studentCanRequest).not.toHaveBeenCalled();
    expect(repo.createRequest).not.toHaveBeenCalled();
    expect(ocr.readLeaveDocument).not.toHaveBeenCalled();
  });

  it('ไม่ใช้ข้อความที่ไม่รู้จักเป็นเหตุผล แต่เก็บต้นฉบับให้ตรวจ', async () => {
    const { service, ocr } = setup();
    const text = 'ก'.repeat(1200);
    ocr.readLeaveDocument.mockResolvedValue({
      lines: [{ text, score: null }],
    });
    await expect(
      service.preview(student, SESSION_ID, evidence),
    ).resolves.toEqual({
      text,
      ...extractLeaveDraft(text),
      nameCheck: 'mismatch',
      documentName: null,
      warnings: [NOT_LEAVE, nameMismatchMessage(text, student)],
    });
  });

  it('รูปที่ถ่ายไกลเตือนก่อนข้ออื่น แต่ยังกรอกข้อมูลให้', async () => {
    const { service, ocr } = setup();
    const lines = [{ text: OWN_LEAVE, score: null }];
    const { warnings } = await service.preview(student, SESSION_ID, evidence);
    ocr.readLeaveDocument.mockResolvedValue({ lines, far: true });
    await expect(service.preview(student, SESSION_ID, evidence)).resolves.toMatchObject({
      text: OWN_LEAVE, nameCheck: 'match', warnings: [FAR_PHOTO, ...warnings],
    });
  });

  it('หน้าอาจารย์ได้คำเตือนเมื่อแนบเอกสารผิด', async () => {
    const { service, repo } = setup();
    vi.mocked(repo.listForTeacher).mockResolvedValue([
      { ocrText: 'ใบเสร็จรับเงิน\n66000001', student: { studentId: '66000001', fullName: 'สมมติ ตัวอย่าง' }, session, createdAt: '2026-10-28T01:00:00Z' },
    ] as never);
    await expect(service.listForTeacher(teacher)).resolves.toMatchObject([{ warnings: [NOT_LEAVE] }]);
  });

  it('หน้าอาจารย์เห็นว่าวันลาไม่ตรงคาบ และใครเช็กชื่อคาบนั้นแล้ว', async () => {
    const { service, repo } = setup();
    const request = (id: string, status: string, studentId: string) => ({
      id, status, sessionId: SESSION_ID, session, createdAt: '2026-10-28T01:00:00Z', ocrText: 'ใบลาป่วย\nสมมติ ตัวอย่าง\nขอลาวันที่ 25 ตุลาคม 2569',
      student: { id: studentId, studentId: null, fullName: 'สมมติ ตัวอย่าง' },
    });
    vi.mocked(repo.listForTeacher).mockResolvedValue([request('a', 'pending', 'u1'), request('b', 'pending', 'u2'), request('c', 'approved', 'u3')] as never);
    const checkIn: CheckIn = { sessionId: SESSION_ID, studentId: 'u1', status: 'present', firstSeenAt: '2026-10-28T02:03:00Z' };
    repo.checkIns.mockResolvedValue([checkIn]);

    const rows = await service.listForTeacher(teacher);
    expect(rows.map((row) => row.checkIn)).toEqual([checkIn, null, null]);
    expect(rows[0].warnings).toEqual(['วันลาในเอกสาร 25 ต.ค. 2569 ไม่ตรงกับคาบนี้']);
    // ใบที่อนุมัติแล้วเปลี่ยนไม่ได้อีก ไม่ต้องถามฐาน
    expect(repo.checkIns).toHaveBeenCalledWith([{ sessionId: SESSION_ID, studentId: 'u1' }, { sessionId: SESSION_ID, studentId: 'u2' }]);
  });

  it('ไม่มีใบที่ยังตรวจได้ ไม่ถามผลเช็กชื่อ', async () => {
    const { service, repo } = setup();
    await expect(service.listPending(teacher)).resolves.toEqual([]);
    expect(repo.checkIns).not.toHaveBeenCalled();
  });

  it('บันทึกฟิลด์ที่ผู้ใช้ตรวจแก้แล้วแยกจากข้อความ OCR', async () => {
    const { service, repo } = setup();
    const details = { facility: 'คลินิกทดสอบ', documentDate: '2026-11-08', leaveStartDate: '2026-11-08', leaveEndDate: '2026-11-09' };
    await service.submit(student, SESSION_ID, 'เหตุผลที่แก้แล้ว', evidence, details);
    expect(repo.createRequest).toHaveBeenCalledWith(expect.objectContaining({ reason: 'เหตุผลที่แก้แล้ว', documentDetails: details }));
  });

  it('ปฏิเสธฟิลด์วันที่ผิดก่อนเรียก OCR หรือเขียนฐาน', async () => {
    const { service, repo, ocr } = setup();
    await expect(service.submit(student, SESSION_ID, 'ป่วย', evidence, { documentDate: '2026-02-30' })).rejects.toMatchObject({ status: 400 });
    expect(ocr.readLeaveDocument).not.toHaveBeenCalled();
    expect(repo.createRequest).not.toHaveBeenCalled();
  });

  it('ปฏิเสธร่างเมื่อไม่มีหลักฐาน ไฟล์ใหญ่ หรือไม่ใช่นักศึกษา', async () => {
    const { service } = setup();
    await expect(service.preview(student, SESSION_ID)).rejects.toMatchObject({
      code: 'EVIDENCE_REQUIRED',
    });
    await expect(
      service.preview(student, SESSION_ID, {
        ...evidence,
        size: 25 * 1024 * 1024 + 1,
      }),
    ).rejects.toMatchObject({ status: 413 });
    await expect(
      service.preview(teacher, SESSION_ID, evidence),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('อ่านหลักฐานเป็นร่างโดยไม่สร้างคำขอหรือเก็บไฟล์', async () => {
    const { service, repo } = setup();
    await expect(
      service.preview(student, SESSION_ID, evidence),
    ).resolves.toEqual({
      text: OWN_LEAVE,
      ...extractLeaveDraft(OWN_LEAVE),
      nameCheck: 'match',
      documentName: null,
      warnings: [],
    });
    expect(repo.createRequest).not.toHaveBeenCalled();
    expect(repo.uploadEvidence).not.toHaveBeenCalled();
  });

  it('ไม่อ่านร่างของคาบที่นักศึกษาไม่มีสิทธิ์', async () => {
    const { service, repo, ocr } = setup();
    repo.studentCanRequest.mockResolvedValue(false);
    await expect(
      service.preview(student, SESSION_ID, evidence),
    ).rejects.toMatchObject({
      status: 404,
      code: 'SESSION_NOT_FOUND',
    });
    expect(ocr.readLeaveDocument).not.toHaveBeenCalled();
  });

  it('ไม่อ่านไฟล์ปลอมและไม่กลืนข้อผิดพลาด OCR ในขั้นร่าง', async () => {
    const { service, ocr } = setup();
    await expect(
      service.preview(student, SESSION_ID, {
        ...evidence,
        buffer: Buffer.from('fake'),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_EVIDENCE' });
    ocr.readLeaveDocument.mockRejectedValue(new Error('OCR unavailable'));
    await expect(
      service.preview(student, SESSION_ID, evidence),
    ).rejects.toThrow('OCR unavailable');
  });

  it('คืนเฉพาะคาบที่นักศึกษามีสิทธิ์ยื่นลา', async () => {
    const { service, repo } = setup();

    await expect(service.listSessions(student)).resolves.toEqual([session]);
    expect(repo.listEligibleSessions).toHaveBeenCalledWith('student-user');
  });

  it('ไม่เรียก OCR เมื่อ session ไม่ใช่วิชาที่ลงทะเบียน', async () => {
    const { service, repo, ocr } = setup();
    repo.studentCanRequest.mockResolvedValue(false);

    await expect(
      service.submit(
        student,
        '99999999-9999-4999-8999-999999999999',
        'ป่วย',
        evidence,
      ),
    ).rejects.toMatchObject({
      status: 404,
      code: 'SESSION_NOT_FOUND',
    });
    expect(ocr.readLeaveDocument).not.toHaveBeenCalled();
    expect(repo.createRequest).not.toHaveBeenCalled();
  });

  it('ข้อมูลคำขอไม่ครบหรือ sessionId ไม่ใช่ UUID ได้ 400 โดยไม่ถามฐานข้อมูล', async () => {
    const { service, repo } = setup();

    for (const [sessionId, reason] of [
      ['', 'ป่วย'],
      ['not-a-uuid', 'ป่วย'],
      [SESSION_ID, undefined],
      [SESSION_ID, 'x'.repeat(1001)],
    ] as Array<[string, string | undefined]>) {
      await expect(
        service.submit(student, sessionId, reason as string, evidence),
      ).rejects.toMatchObject({ status: 400 });
    }
    expect(repo.studentCanRequest).not.toHaveBeenCalled();
  });

  it('อ่านใบลาโดยยังไม่เลือกคาบ ได้ 400 ไม่ถามฐานข้อมูลและไม่ส่งไปอ่าน', async () => {
    const { service, repo, ocr } = setup();
    for (const sessionId of [undefined, '', 'not-a-uuid', [SESSION_ID]]) {
      await expect(service.preview(student, sessionId as string, evidence)).rejects.toMatchObject({ status: 400, message: 'เลือกคาบที่ต้องการลา' });
    }
    expect(repo.studentCanRequest).not.toHaveBeenCalled();
    expect(ocr.readLeaveDocument).not.toHaveBeenCalled();
  });

  it('ปฏิเสธไฟล์ที่ Content-Type ไม่ตรงกับข้อมูลจริง', async () => {
    const { service, repo } = setup();

    await expect(
      service.submit(student, SESSION_ID, 'ป่วย', {
        ...evidence,
        buffer: Buffer.from('not a png'),
      }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_EVIDENCE' });
    expect(repo.createRequest).not.toHaveBeenCalled();
  });

  it('ตอบ 409 เมื่อมีคำขอลาของคาบนี้แล้ว', async () => {
    const { service, repo } = setup();
    repo.createRequest.mockRejectedValue(new Error('LEAVE_REQUEST_DUPLICATE'));

    await expect(
      service.submit(student, SESSION_ID, 'ป่วย', evidence),
    ).rejects.toMatchObject({
      status: 409,
      code: 'LEAVE_REQUEST_DUPLICATE',
    });
  });

  it('ลาหลายคาบแล้วมีคาบที่ส่งไปแล้ว ตอบ 409 และลบไฟล์ที่เพิ่งอัปโหลด', async () => {
    const { service, repo } = setup();
    repo.createBatch.mockRejectedValue(new Error('LEAVE_REQUEST_DUPLICATE'));
    await expect(service.submit(student, [SESSION_ID, '22222222-2222-4222-8222-222222222222'], 'ป่วย', evidence))
      .rejects.toMatchObject({ status: 409, code: 'LEAVE_REQUEST_DUPLICATE' });
    const [[path]] = repo.uploadEvidence.mock.calls as unknown as [string][];
    expect(repo.deleteEvidence).toHaveBeenCalledExactlyOnceWith(path);
  });

  it('มีคำขอที่ยังไม่ถูกปฏิเสธอยู่แล้ว ตอบ 409 โดยไม่เรียก OCR', async () => {
    const { service, repo, ocr } = setup();
    repo.hasActiveRequest.mockResolvedValue(true);

    await expect(
      service.submit(student, SESSION_ID, 'ป่วย', evidence),
    ).rejects.toMatchObject({ status: 409, code: 'LEAVE_REQUEST_DUPLICATE' });
    expect(repo.hasActiveRequest).toHaveBeenCalledWith('student-user', SESSION_ID);
    expect(ocr.readLeaveDocument).not.toHaveBeenCalled();
    expect(repo.createRequest).not.toHaveBeenCalled();
  });

  it('คาบที่เช็กชื่อแล้วขอลาไม่ได้ ไม่เรียก OCR และไม่สร้างคำขอ', async () => {
    const { service, repo, ocr } = setup();
    const other = '11111111-1111-4111-8111-111111111112';
    repo.checkIns.mockResolvedValue([{ sessionId: other, studentId: 'student-user', status: 'late', firstSeenAt: null }]);

    await expect(service.submit(student, [SESSION_ID, other], 'ป่วย', evidence))
      .rejects.toMatchObject({ status: 409, code: 'ALREADY_CHECKED_IN' });
    expect(repo.checkIns).toHaveBeenCalledWith([{ sessionId: SESSION_ID, studentId: 'student-user' }, { sessionId: other, studentId: 'student-user' }]);
    expect(ocr.readLeaveDocument).not.toHaveBeenCalled();
    expect(repo.createBatch).not.toHaveBeenCalled();
  });

  it('อ่านร่างกับยื่นลามีเพดานของตัวเอง ไม่นับรวมกัน', () => {
    const guards = (name: 'preview' | 'submit') =>
      Reflect.getMetadata('__guards__', LeaveController.prototype[name]) as unknown[];
    expect(guards('preview')).toEqual([PreviewLimitGuard]);
    expect(guards('submit')).toEqual([SubmitLimitGuard]);
  });

  describe('ชื่อในใบลา', () => {
    const OTHER = 'ใบรับรองแพทย์\nนายมานะ รักเรียน\nควรหยุดพัก 1 วัน';
    const reads = (ocr: ReturnType<typeof setup>['ocr'], text: string) =>
      ocr.readLeaveDocument.mockResolvedValue({ lines: [{ text, score: null }] });

    it.each([[SESSION_ID], [[SESSION_ID, '22222222-2222-4222-8222-222222222222']]])('ใบของคนอื่นส่งไม่ได้ ไม่เก็บไฟล์และไม่สร้างคำขอ (%j)', async (ids) => {
      const { service, repo, ocr } = setup();
      reads(ocr, OTHER);
      await expect(service.submit(student, ids, 'ป่วย', evidence)).rejects.toMatchObject({
        status: 403, code: 'LEAVE_NAME_MISMATCH', message: nameMismatchMessage(OTHER, student),
      });
      expect(repo.uploadEvidence).not.toHaveBeenCalled();
      expect(repo.createRequest).not.toHaveBeenCalled();
      expect(repo.createBatch).not.toHaveBeenCalled();
    });

    it('ร่างบอกว่าชื่อไม่ตรง แล้วตอนส่งไฟล์เดิมถูกกันโดยไม่อ่านซ้ำ', async () => {
      const { service, ocr } = setup();
      reads(ocr, OTHER);
      await expect(service.preview(student, SESSION_ID, evidence)).resolves.toMatchObject({
        nameCheck: 'mismatch', documentName: 'มานะ รักเรียน', warnings: [nameMismatchMessage(OTHER, student)],
      });
      await expect(service.submit(student, SESSION_ID, 'ป่วย', evidence)).rejects.toMatchObject({ code: 'LEAVE_NAME_MISMATCH' });
      expect(ocr.readLeaveDocument).toHaveBeenCalledTimes(1);
    });

    it('อ่านร่างของตัวเองแล้วส่งไฟล์อื่น ต้องอ่านไฟล์ที่ส่งจริง', async () => {
      const { service, repo, ocr } = setup();
      await service.preview(student, SESSION_ID, evidence);
      reads(ocr, OTHER);
      const swapped = { ...evidence, buffer: Buffer.concat([evidence.buffer, Buffer.from([1])]), size: 10 };
      await expect(service.submit(student, SESSION_ID, 'ป่วย', swapped)).rejects.toMatchObject({ code: 'LEAVE_NAME_MISMATCH' });
      expect(repo.createRequest).not.toHaveBeenCalled();
    });

    it('ผลอ่านของคนหนึ่งไม่ถูกใช้กับอีกคนที่ส่งไฟล์เดียวกัน', async () => {
      const { service, ocr } = setup();
      await service.preview(student, SESSION_ID, evidence);
      const friend = { ...student, id: 'friend', studentId: '66000002', fullName: 'เพื่อน ร่วมห้อง' };
      await expect(service.submit(friend, SESSION_ID, 'ป่วย', evidence)).rejects.toMatchObject({ code: 'LEAVE_NAME_MISMATCH' });
      expect(ocr.readLeaveDocument).toHaveBeenCalledTimes(2);
    });

    it('ชื่อตรงแล้วเก็บข้อความพร้อมคำขอ ไม่อ่านซ้ำเบื้องหลัง', async () => {
      const { service, repo, ocr } = setup();
      await service.preview(student, SESSION_ID, evidence);
      await expect(service.submit(student, SESSION_ID, 'ป่วย', evidence))
        .resolves.toEqual({ id: 'leave-1', status: 'pending', ocrStatus: 'completed' });
      expect(repo.createRequest).toHaveBeenCalledWith({
        studentId: 'student-user', sessionId: SESSION_ID, reason: 'ป่วย',
        documentDetails: documentDetailsSchema.parse({}), ocrText: OWN_LEAVE, ocrStatus: 'completed',
      });
      expect(ocr.readLeaveDocument).toHaveBeenCalledTimes(1);
      expect(repo.saveOcrResult).not.toHaveBeenCalled();
    });

    it('ใบภาษาอังกฤษกับชื่อบัญชีไทย ส่งได้ให้อาจารย์ตรวจเอง', async () => {
      const { service, repo, ocr } = setup();
      reads(ocr, 'MEDICAL CERTIFICATE\nPatient name: Mr. Example Person should rest for two days');
      await expect(service.submit(student, SESSION_ID, 'ป่วย', evidence)).resolves.toMatchObject({ status: 'pending' });
      expect(repo.createRequest).toHaveBeenCalled();
    });
  });

  it('ตัวอ่านล่มตอนส่ง อ่านต่อเบื้องหลังทีละใบ ใบที่พังไม่ทำให้ใบถัดไปค้าง', async () => {
    const { service, repo, ocr } = setup();
    let n = 0;
    repo.createRequest.mockImplementation(async () => ({ id: `leave-${++n}` }));
    let reading = 0;
    let most = 0;
    let background = 0;
    ocr.readLeaveDocument.mockImplementation((async (_image: Buffer, _mime: string, _route: string, timeout: number) => {
      if (timeout < 100_000) throw new Error('typhoon');
      most = Math.max(most, ++reading);
      await new Promise((resolve) => setTimeout(resolve, 5));
      reading--;
      if (++background === 1) throw new Error('typhoon');
      return { lines: [{ text: OWN_LEAVE, score: null }] };
    }) as never);
    await Promise.all([1, 2, 3].map(() => service.submit(student, SESSION_ID, 'ป่วย', evidence)));
    await vi.waitFor(() => expect(repo.saveOcrResult).toHaveBeenCalledTimes(3));
    expect(most).toBe(1);
    expect(repo.saveOcrResult.mock.calls.map((c: unknown[]) => c[2])).toEqual(['failed', 'completed', 'completed']);
  });

  it('Typhoon ล้มเหลวแล้วยังบันทึกคำขอและหลักฐานเพื่อให้อาจารย์ตรวจเอง', async () => {
    const { service, repo, ocr } = setup();
    ocr.readLeaveDocument.mockRejectedValue(new Error('typhoon unavailable'));

    await expect(
      service.submit(student, SESSION_ID, 'ป่วย', evidence),
    ).resolves.toMatchObject({ id: 'leave-1', status: 'pending' });
    expect(repo.uploadEvidence).toHaveBeenCalledOnce();
    expect(repo.createAttachment).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(repo.saveOcrResult).toHaveBeenCalledWith('leave-1', '', 'failed'));
  });

  it('Storage ล้มเหลวแล้วล้างไฟล์และคำขอ แต่ไม่กลืน error', async () => {
    const { service, repo } = setup();
    const storageError = new Error('storage unavailable');
    repo.uploadEvidence.mockRejectedValue(storageError);

    await expect(
      service.submit(student, SESSION_ID, 'ป่วย', evidence),
    ).rejects.toBe(storageError);
    expect(repo.deleteEvidence).toHaveBeenCalledOnce();
    expect(repo.createRequest).not.toHaveBeenCalled();
  });

  it('อัปโหลดหลักฐานก่อนสร้างคำขอ จะได้ไม่เหลือคำขอที่ไม่มีหลักฐาน', async () => {
    const { service, repo } = setup();
    await service.submit(student, SESSION_ID, 'ป่วย', evidence);
    expect(repo.uploadEvidence.mock.invocationCallOrder[0]).toBeLessThan(
      repo.createRequest.mock.invocationCallOrder[0],
    );
  });

  it('บันทึกไฟล์แนบไม่สำเร็จ ล้างทั้งไฟล์และคำขอ ส่งใหม่ได้', async () => {
    const { service, repo } = setup();
    repo.createAttachment.mockRejectedValue(new Error('db down'));
    await expect(service.submit(student, SESSION_ID, 'ป่วย', evidence)).rejects.toThrow('db down');
    expect(repo.deleteEvidence).toHaveBeenCalledOnce();
    expect(repo.deleteRequest).toHaveBeenCalledWith('leave-1');
  });

  it('เปิดเซิร์ฟเวอร์ใหม่ปรับใบลาที่อ่านค้าง ฐานข้อมูลล่มก็ไม่ throw', async () => {
    const { service, repo } = setup();
    await service.failStaleOcr();
    expect(repo.failStaleOcr).toHaveBeenCalledWith(expect.any(Date));
    repo.failStaleOcr.mockRejectedValue(new Error('db down'));
    await expect(service.failStaleOcr()).resolves.toBeUndefined();
  });

  it('requestId ไม่ใช่ UUID ได้ 404 โดยไม่ถามฐานข้อมูล', async () => {
    const { service, repo } = setup();

    await expect(
      service.review(teacher, 'bad-id', 'approved'),
    ).rejects.toMatchObject({
      status: 404,
      code: 'LEAVE_REQUEST_NOT_FOUND',
    });
    await expect(service.evidenceUrl(student, 'bad-id')).rejects.toMatchObject({
      status: 404,
      code: 'LEAVE_REQUEST_NOT_FOUND',
    });
    expect(repo.reviewRequest).not.toHaveBeenCalled();
    expect(repo.signedEvidenceUrl).not.toHaveBeenCalled();
  });
});

describe('LeaveService.review หมายเหตุ', () => {
  const id = '11111111-1111-4111-8111-111111111111';

  it.each([123, { a: 1 }, ['x'], true, 'x'.repeat(1001)])(
    'หมายเหตุที่ไม่ถูกต้องได้ 400 ไม่เรียกฐาน (%s)',
    async (note) => {
      const { service, repo } = setup();
      await expect(service.review(teacher, id, 'approved', note)).rejects.toMatchObject({
        status: 400,
      });
      expect(repo.reviewRequest).not.toHaveBeenCalled();
    },
  );

  it('ตัดช่องว่าง ว่างหรือไม่ส่งเป็น null', async () => {
    const { service, repo } = setup();
    await service.review(teacher, id, 'approved', '  ok  ');
    await service.review(teacher, id, 'rejected', '   ');
    await service.review(teacher, id, 'rejected');
    expect((repo.reviewRequest.mock.calls as unknown[][]).map((c) => c[3])).toEqual(['ok', null, null]);
  });
});

describe('LeaveService.review คาบที่เช็กชื่อแล้ว', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const checkIn: CheckIn = { sessionId: SESSION_ID, studentId: 'student-user', status: 'present', firstSeenAt: null };

  it('อนุมัติโดยยังไม่รู้ว่าเช็กชื่อแล้วไม่ได้ ยืนยันแล้วจึงอนุมัติ', async () => {
    const { service, repo } = setup();
    repo.checkInOf.mockResolvedValue(checkIn);
    for (const confirm of [undefined, false, 'true'])
      await expect(service.review(teacher, id, 'approved', null, confirm)).rejects.toMatchObject({ status: 409, code: 'ALREADY_CHECKED_IN' });
    expect(repo.checkInOf).toHaveBeenCalledWith(id, 'teacher-user');
    expect(repo.reviewRequest).not.toHaveBeenCalled();
    await expect(service.review(teacher, id, 'approved', null, true)).resolves.toEqual({ id, status: 'approved' });
  });

  it('ไม่อนุมัติไม่ต้องดูผลเช็กชื่อ', async () => {
    const { service, repo } = setup();
    await service.review(teacher, id, 'rejected');
    expect(repo.checkInOf).not.toHaveBeenCalled();
    expect(repo.reviewRequest).toHaveBeenCalledOnce();
  });
});

describe('LeaveController', () => {
  it('decision ที่ไม่รองรับได้ 400 แบบ error กลาง', () => {
    const { service } = setup();
    const controller = new LeaveController(service);

    expect(() =>
      controller.review(teacher, 'leave-1', 'waiting' as 'approved'),
    ).toThrowError(AppError);
    expect(() =>
      controller.review(teacher, 'leave-1', 'waiting' as 'approved'),
    ).toThrowError(
      expect.objectContaining({ status: 400, code: 'BAD_REQUEST' }),
    );
  });
});

describe('เหตุผลจากเอกสาร', () => {
  it('ดึงเหตุผลจากเอกสารลาป่วยแบบฟอร์ม', () => {
    const text = `ข้อมูลสมมติสำหรับทดสอบระบบเท่านั้น
หลักฐานลาป่วยสมมติ
มหาวิทยาลัยประกายหมึกทดสอบ
ชื่อ นักศึกษาจำลอง ใบทดสอบ
รหัสนักศึกษา TEST0001
รายวิชา TEST101
วันที่ลา 9 พฤศจิกายน 2026
เหตุผล มีไข้และเจ็บคอ ขอพักรักษาตัว 1 วัน
ClassPing • หน้า 1 / 1`;
    expect(extractLeaveDraft(text).reason).toBe('มีไข้และเจ็บคอ ขอพักรักษาตัว 1 วัน');
  });

  it('ดึงเหตุผลจากเอกสารลากิจแบบฟอร์ม', () => {
    const text = `ข้อมูลสมมติสำหรับทดสอบระบบเท่านั้น
หลักฐานลากิจสมมติ
มหาวิทยาลัยประกายหมึกทดสอบ
ชื่อ นักศึกษาจำลอง ใบทดสอบ
รหัสนักศึกษา TEST0001
รายวิชา TEST102
วันที่ลา 11–13 พฤศจิกายน 2026
เหตุผล ต้องดูแลสมาชิกในครอบครัวต่างจังหวัด
ClassPing • หน้า 1 / 1`;
    expect(extractLeaveDraft(text).reason).toBe('ต้องดูแลสมาชิกในครอบครัวต่างจังหวัด');
  });

  it('ดึงการวินิจฉัยจากใบรับรองแพทย์', () => {
    const text = `โรงพยาบาลกรุงเทพ
ใบรับรองแพทย์
ตรวจร่างกาย นายสมชาย ใจดี
การวินิจฉัยโรค: อาหารเป็นพิษเฉียบพลัน (Acute Gastroenteritis)
เห็นควรให้พักรักษาตัว 2 วัน`;
    expect(extractLeaveDraft(text).reason).toBe('อาหารเป็นพิษเฉียบพลัน (Acute Gastroenteritis)');
  });
});

describe('ข้อความที่ผู้ใช้เห็นเมื่อทำไม่ได้', () => {
  const ID = '33333333-3333-4333-8333-333333333333';

  it.each([
    ['LEAVE_REQUEST_NOT_FOUND', 404, 'LEAVE_REQUEST_NOT_FOUND'],
    ['LEAVE_REQUEST_NOT_PENDING', 409, 'LEAVE_REQUEST_NOT_PENDING'],
    ['LEAVE_REQUEST_FORBIDDEN', 403, 'FORBIDDEN'],
  ])('ตรวจใบลา: %s ได้ %i', async (message, status, code) => {
    const { service, repo } = setup();
    repo.reviewRequest.mockRejectedValue(new Error(message));
    await expect(service.review(teacher, ID, 'rejected')).rejects.toMatchObject({ status, code });
  });

  it.each([
    ['LEAVE_REQUEST_NOT_FOUND', 404, 'LEAVE_REQUEST_NOT_FOUND'],
    ['LEAVE_REQUEST_FORBIDDEN', 403, 'FORBIDDEN'],
    ['EVIDENCE_NOT_FOUND', 404, 'EVIDENCE_NOT_FOUND'],
  ])('เปิดหลักฐาน: %s ได้ %i', async (message, status, code) => {
    const { service, repo } = setup();
    repo.signedEvidenceUrl.mockRejectedValue(new Error(message));
    await expect(service.evidenceUrl(student, ID)).rejects.toMatchObject({ status, code });
  });

  it('ระบบล่มไม่ถูกบอกว่าไม่พบ', async () => {
    const { service, repo } = setup();
    const down = new AppError(503, 'DB_UNAVAILABLE', 'ล่ม');
    repo.reviewRequest.mockRejectedValue(down);
    repo.signedEvidenceUrl.mockRejectedValue(down);
    await expect(service.review(teacher, ID, 'rejected')).rejects.toBe(down);
    await expect(service.evidenceUrl(student, ID)).rejects.toBe(down);
  });

  it('ใช้ผิดบทบาทไม่ถึงฐานข้อมูล', async () => {
    const { service, repo } = setup();
    const admin: AppUser = { ...teacher, role: 'admin' };
    const forbidden = { status: 403 };
    await expect(service.review(student, ID, 'approved')).rejects.toMatchObject(forbidden);
    await expect(service.listForTeacher(student)).rejects.toMatchObject(forbidden);
    await expect(service.evidenceUrl(admin, ID)).rejects.toMatchObject(forbidden);
    await expect(async () => service.listMine(teacher)).rejects.toMatchObject(forbidden);
    for (const call of [repo.reviewRequest, repo.listForTeacher, repo.signedEvidenceUrl, repo.listByStudent]) expect(call).not.toHaveBeenCalled();
  });
});

describe('ขอบของการส่งใบลา', () => {
  const ids = (count: number) => Array.from({ length: count }, (_, index) => `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`);

  it('ลาได้ครั้งละ 30 คาบ เกินไปหนึ่ง ไม่เลือกเลย หรือเลขคาบผิด ไม่รับ', async () => {
    const { service, repo } = setup();
    await expect(service.submit(student, ids(30), 'ป่วย', evidence)).resolves.toMatchObject({ ocrStatus: 'completed' });
    repo.createBatch.mockClear();
    for (const wrong of [ids(31), [], ['x'], [SESSION_ID, 'x'], [SESSION_ID, 7] as never])
      await expect(service.submit(student, wrong, 'ป่วย', evidence)).rejects.toMatchObject({ status: 400, code: 'BAD_REQUEST' });
    expect(repo.createBatch).not.toHaveBeenCalled();
    expect(repo.createRequest).not.toHaveBeenCalled();
  });

  it('ชื่อไฟล์ยาวเกิน 255 ตัดให้พอดีโดยเก็บนามสกุลไว้', () => {
    const fits = `${'ก'.repeat(251)}.png`;
    expect(evidenceName(fits, 'temp')).toBe(fits);
    expect(evidenceName(`ก${fits}`, 'temp')).toBe(fits);
  });

  it('ส่งไม่สำเร็จแล้วกดส่งใหม่ ใช้ข้อความที่อ่านไว้ ไม่อ่านเอกสารซ้ำ', async () => {
    const { service, repo, ocr } = setup();
    repo.createRequest.mockRejectedValueOnce(new Error('db down'));
    await expect(service.submit(student, SESSION_ID, 'ป่วย', evidence)).rejects.toThrow();
    await expect(service.submit(student, SESSION_ID, 'ป่วย', evidence)).resolves.toMatchObject({ id: 'leave-1' });
    expect(ocr.readLeaveDocument).toHaveBeenCalledTimes(1);
  });
});

describe('LeaveService.review ฝากแจ้งเตือนนักศึกษา', () => {
  const id = '11111111-1111-4111-8111-111111111111';

  it('อนุมัติหรือไม่อนุมัติก็บอก ตรวจไม่สำเร็จไม่บอก', async () => {
    const { service, repo, notices } = setup();
    await service.review(teacher, id, 'approved');
    await service.review(teacher, id, 'rejected');
    expect(notices.leaveReviewed.mock.calls).toEqual([[id], [id]]);
    repo.reviewRequest.mockRejectedValueOnce(new Error('LEAVE_REQUEST_NOT_PENDING'));
    await expect(service.review(teacher, id, 'approved')).rejects.toMatchObject({ status: 409 });
    expect(notices.leaveReviewed).toHaveBeenCalledTimes(2);
  });

  it('แจ้งเตือนค้าง การตรวจใบลาไม่รอ', async () => {
    const { service, notices } = setup();
    notices.leaveReviewed.mockReturnValue(new Promise<void>(() => {}));
    await service.review(teacher, id, 'approved');
    expect(notices.leaveReviewed).toHaveBeenCalledOnce();
  });
});
