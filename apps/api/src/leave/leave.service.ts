import { Inject, Injectable, Logger } from '@nestjs/common';
import { checkLeaveDates, checkLeaveDocument, checkLeaveName, NAME_MISSING, nameMismatchMessage, readDocumentName } from './leave-check.js';
import { documentDetailsSchema, extractLeaveDraft } from './leave-draft.js';
import { parseBody } from '../common/validate.js';
import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../common/app-error.js';
import { looksLike } from '../common/image-type.js';
import { FAR_PHOTO, LeaveOcrClient } from './leave-ocr.client.js';
import { writeOcrTextLog } from '../common/ocr-text-log.js';
import { NoticeQueue } from '../notices/notice-queue.js';
import type { AppUser } from '../users/users.service.js';
import {
  LEAVE_REPO,
  type LeaveRepo,
  type LeaveRequestView,
  type LeaveSessionOption,
} from './leave.repo.js';

export const MAX_EVIDENCE_BYTES = 25 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

export interface LeaveEvidence {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

// ชื่อที่นักศึกษาเห็นในแอป ชื่อในช่องของไฟล์อาจเป็นไฟล์ชั่วคราวหรือถูกแปลงเป็นรหัส
export function evidenceName(shown: unknown, uploaded: string): string {
  if (typeof shown !== 'string') return uploaded;
  const name = shown.replace(/\p{C}/gu, '').split(/[\\/]/).at(-1)!.trim();
  if (!name) return uploaded;
  const extension = name.match(/\.[a-z]{3,4}$/i)?.[0] ?? '';
  return name.length > 255 ? name.slice(0, 255 - extension.length) + extension : name;
}

const MAX_REVIEW_NOTE = 1000;

// หมายเหตุเป็นข้อความเท่านั้น ว่างถือว่าไม่มี
function parseReviewNote(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new AppError(400, 'BAD_REQUEST', 'หมายเหตุต้องเป็นข้อความ');
  }
  const note = value.trim();
  if (note.length > MAX_REVIEW_NOTE) {
    throw new AppError(400, 'BAD_REQUEST', `หมายเหตุยาวเกิน ${MAX_REVIEW_NOTE} ตัวอักษร`);
  }
  return note || null;
}

// PDF หลายหน้าใช้เวลานาน และ fetch ของ Node รอหัวคำตอบได้ไม่เกิน 5 นาที
const BACKGROUND_OCR_MS = 290_000;
// แอปรอผลส่งไม่เกิน 120 วิ เผื่อเวลาอัปโหลดไฟล์ไว้
const SUBMIT_OCR_MS = 90_000;
// ข้อความที่อ่านจากไฟล์เดิมตอนอ่านร่าง ใช้ตรวจชื่อตอนส่งโดยไม่ต้องอ่านซ้ำ
const READ_KEEP_MS = 60 * 60_000;
const READ_KEEP_MAX = 200;

@Injectable()
export class LeaveService {
  private ocrQueue: Promise<void> = Promise.resolve();
  private readonly logger = new Logger(LeaveService.name);
  private readonly reads = new Map<string, { text: string; at: number }>();

  constructor(
    @Inject(LEAVE_REPO) private readonly repo: LeaveRepo,
    private readonly ocr: LeaveOcrClient,
    @Inject(NoticeQueue) private readonly notices: Pick<NoticeQueue, 'leaveReviewed'>,
  ) {}

  private validateEvidence(
    evidence?: LeaveEvidence,
  ): asserts evidence is LeaveEvidence {
    if (!evidence)
      throw new AppError(400, 'EVIDENCE_REQUIRED', 'แนบหลักฐานการลา');
    if (!EXTENSIONS[evidence.mimetype]) {
      throw new AppError(
        400,
        'UNSUPPORTED_EVIDENCE',
        'รองรับเฉพาะไฟล์ PDF, JPG หรือ PNG',
      );
    }
    if (evidence.size <= 0 || evidence.size > MAX_EVIDENCE_BYTES) {
      throw new AppError(
        413,
        'EVIDENCE_TOO_LARGE',
        'ไฟล์หลักฐานต้องมีขนาดไม่เกิน 25 MB',
      );
    }
    const validFile =
      evidence.mimetype === 'application/pdf'
        ? evidence.buffer.subarray(0, 5).toString() === '%PDF-'
        : looksLike(evidence.mimetype, evidence.buffer);
    if (!validFile)
      throw new AppError(400, 'INVALID_EVIDENCE', 'ชนิดไฟล์หลักฐานไม่ถูกต้อง');
  }

  async preview(user: AppUser, sessionId: string, evidence?: LeaveEvidence) {
    if (user.role !== 'student' || !user.studentId)
      throw new AppError(403, 'STUDENT_ONLY', 'ยื่นลาได้เฉพาะบัญชีนักศึกษา');
    if (typeof sessionId !== 'string' || !UUID.test(sessionId))
      throw new AppError(400, 'BAD_REQUEST', 'เลือกคาบที่ต้องการลา');
    this.validateEvidence(evidence);
    if (!(await this.repo.studentCanRequest(user.id, sessionId)))
      throw new AppError(
        404,
        'SESSION_NOT_FOUND',
        'ไม่พบคาบเรียนที่นักศึกษาลงทะเบียนไว้',
      );
    const ocr = await this.ocr.readLeaveDocument(
      evidence.buffer,
      evidence.mimetype,
    );
    const raw = ocr.lines.map((line) => line.text).join('\n');
    const text = raw.trim();
    this.keepRead(user, evidence, raw);
    await writeOcrTextLog(user, 'ใบลา', raw);
    const nameCheck = checkLeaveName(text, user);
    return {
      text,
      ...extractLeaveDraft(text),
      nameCheck,
      documentName: readDocumentName(text),
      warnings: [
        ...(ocr.far ? [FAR_PHOTO] : []),
        ...checkLeaveDocument(text, user)
          .map((warning) => (warning === NAME_MISSING ? nameMismatchMessage(text, user) : warning)),
      ],
    };
  }

  private readKey(user: AppUser, evidence: LeaveEvidence) {
    return `${user.id}:${createHash('sha256').update(evidence.buffer).digest('hex')}`;
  }

  private keepRead(user: AppUser, evidence: LeaveEvidence, text: string) {
    const now = Date.now();
    for (const [key, read] of this.reads) if (now - read.at > READ_KEEP_MS) this.reads.delete(key);
    const key = this.readKey(user, evidence);
    this.reads.delete(key);
    this.reads.set(key, { text, at: now });
    if (this.reads.size > READ_KEEP_MAX) this.reads.delete(this.reads.keys().next().value!);
  }

  // ข้อความในหลักฐานที่จะส่ง อ่านไม่ได้ตอนนี้คืน null
  private async evidenceText(user: AppUser, evidence: LeaveEvidence): Promise<string | null> {
    const kept = this.reads.get(this.readKey(user, evidence));
    if (kept && Date.now() - kept.at <= READ_KEEP_MS) return kept.text;
    try {
      const ocr = await this.ocr.readLeaveDocument(evidence.buffer, evidence.mimetype, '/leave/ocr', SUBMIT_OCR_MS);
      const text = ocr.lines.map((line) => line.text).join('\n');
      this.keepRead(user, evidence, text);
      await writeOcrTextLog(user, 'ใบลา', text);
      return text;
    } catch {
      return null;
    }
  }

  async submit(
    user: AppUser,
    selection: string | string[],
    reason: string,
    evidence?: LeaveEvidence,
    documentDetails?: unknown,
  ) {
    if (user.role !== 'student' || !user.studentId)
      throw new AppError(403, 'STUDENT_ONLY', 'ยื่นลาได้เฉพาะบัญชีนักศึกษา');
    const selected = Array.isArray(selection) ? selection : [selection];
    if (!selected.length || selected.length > 30 || selected.some(id => typeof id !== 'string' || !UUID.test(id)))
      throw new AppError(400, 'BAD_REQUEST', 'เลือกคาบที่ต้องการลา 1–30 คาบ');
    const sessionIds = [...new Set(selected.map(id => id.toLowerCase()))];
    const [sessionId] = sessionIds;
    const cleanReason = typeof reason === 'string' ? reason.trim() : '';
    if (!cleanReason)
      throw new AppError(400, 'REASON_REQUIRED', 'ใส่เหตุผลการลา');
    if (cleanReason.length > 1000)
      throw new AppError(
        400,
        'BAD_REQUEST',
        'เหตุผลการลายาวเกิน 1000 ตัวอักษร',
      );
    const details = parseBody(documentDetailsSchema, documentDetails ?? {});
    this.validateEvidence(evidence);
    for (const id of sessionIds) {
      if (!(await this.repo.studentCanRequest(user.id, id))) {
        throw new AppError(404, 'SESSION_NOT_FOUND', 'ไม่พบคาบเรียนที่นักศึกษาลงทะเบียนไว้');
      }
      if (await this.repo.hasActiveRequest(user.id, id)) {
        throw new AppError(409, 'LEAVE_REQUEST_DUPLICATE', 'มีคำขอลาที่ส่งแล้วในคาบที่เลือก');
      }
    }

    if ((await this.repo.checkIns(sessionIds.map(id => ({ sessionId: id, studentId: user.id })))).length) {
      throw new AppError(409, 'ALREADY_CHECKED_IN', 'ลาคาบที่เช็กชื่อแล้วไม่ได้ ถ้าผลผิดให้แจ้งอาจารย์');
    }

    // ชื่อไม่ตรงส่งไม่ได้ ถ้าตัวอ่านล่มยังให้ส่งได้ แล้วอ่านต่อเบื้องหลังให้อาจารย์เห็นคำเตือน
    const text = await this.evidenceText(user, evidence);
    if (text !== null && checkLeaveName(text, user) === 'mismatch')
      throw new AppError(403, 'LEAVE_NAME_MISMATCH', nameMismatchMessage(text, user));
    const ocrResult = { ocrText: text ?? '', ocrStatus: text === null ? 'pending' as const : 'completed' as const };

    if (sessionIds.length > 1) {
      const path = `${user.id}/${randomUUID()}.${EXTENSIONS[evidence.mimetype]}`;
      await this.repo.uploadEvidence(path, evidence.buffer, evidence.mimetype);
      let requests;
      try {
        requests = await this.repo.createBatch({
          studentId: user.id,
          sessionIds,
          reason: cleanReason,
          documentDetails: details,
          path,
          fileName: evidence.originalname,
          mime: evidence.mimetype,
          size: evidence.size,
        });
      } catch (error) {
        await this.repo.deleteEvidence(path).catch(() => undefined);
        if (error instanceof Error && error.message === 'LEAVE_REQUEST_DUPLICATE') {
          throw new AppError(409, 'LEAVE_REQUEST_DUPLICATE', 'มีคำขอลาที่ส่งแล้วในคาบที่เลือก');
        }
        throw error;
      }
      const requestIds = requests.map(({ id }) => id);
      // ฟังก์ชันในฐานสร้างทุกคำขอเป็นรออ่าน ข้อความที่อ่านแล้วต้องเขียนตาม เขียนไม่ได้ให้อ่านใหม่เบื้องหลัง
      const saved = text !== null && await Promise.all(requestIds.map(id => this.repo.saveOcrResult(id, text, 'completed')))
        .then(() => true, () => false);
      this.finishRead(requestIds, evidence, user, saved ? text : null);
      return { id: requestIds[0], requestIds, status: 'pending', ocrStatus: saved ? 'completed' : 'pending' };
    }

    // อัปโหลดก่อนบันทึก ถ้าเซิร์ฟเวอร์ดับกลางทางจะไม่เหลือคำขอที่ไม่มีหลักฐาน ไฟล์ค้างถูกเก็บกวาดเอง
    const path = `${user.id}/${randomUUID()}.${EXTENSIONS[evidence.mimetype]}`;
    let request;
    try {
      await this.repo.uploadEvidence(path, evidence.buffer, evidence.mimetype);
      request = await this.repo.createRequest({
        studentId: user.id,
        sessionId,
        reason: cleanReason,
        documentDetails: details,
        ...ocrResult,
      });
      await this.repo.createAttachment({
        requestId: request.id,
        path,
        fileName: evidence.originalname,
        mime: evidence.mimetype,
        size: evidence.size,
      });
    } catch (error) {
      await this.repo.deleteEvidence(path).catch(() => undefined);
      if (request) await this.repo.deleteRequest(request.id).catch(() => undefined);
      if (error instanceof Error && error.message === 'LEAVE_REQUEST_DUPLICATE') {
        throw new AppError(409, 'LEAVE_REQUEST_DUPLICATE', 'ส่งคำขอลาสำหรับคาบนี้แล้ว');
      }
      throw error;
    }

    this.finishRead([request.id], evidence, user, text);
    return { id: request.id, status: 'pending', ocrStatus: ocrResult.ocrStatus };
  }

  // ส่งแล้วไม่ต้องเก็บข้อความไว้อีก ที่ยังอ่านไม่ได้ให้อ่านต่อเบื้องหลัง
  private finishRead(requestIds: string[], evidence: LeaveEvidence, user: AppUser, text: string | null) {
    if (text === null) void this.readOcrLater(requestIds, evidence, user);
    else this.reads.delete(this.readKey(user, evidence));
  }

  // Typhoon อ่านได้ทีละใบ จึงต่อคิวไว้ที่นี่ เวลารอคิวจะได้ไม่กินเวลาอ่านของใบถัดไป
  private readOcrLater(requestIds: string[], evidence: LeaveEvidence, user: AppUser) {
    this.ocrQueue = this.ocrQueue.then(() => this.readOcr(requestIds, evidence, user));
    return this.ocrQueue;
  }

  private async readOcr(requestIds: string[], evidence: LeaveEvidence, user: AppUser) {
    try {
      const ocr = await this.ocr.readLeaveDocument(
        evidence.buffer,
        evidence.mimetype,
        '/leave/ocr',
        BACKGROUND_OCR_MS,
      );
      await writeOcrTextLog(user, 'ใบลา', ocr.lines.map((line) => line.text).join('\n'));
      const text = ocr.lines.map((line) => line.text).join('\n');
      await Promise.all(requestIds.map(id => this.repo.saveOcrResult(id, text, 'completed')));
    } catch {
      // OCR เป็นข้อมูลช่วยตรวจ อาจารย์ยังดูรูปหลักฐานเองได้เมื่อบริการล่ม
      await Promise.allSettled(requestIds.map(id => this.repo.saveOcrResult(id, '', 'failed')));
    }
  }

  // งานอ่านอยู่ในหน่วยความจำ ปิดเซิร์ฟเวอร์กลางคันแล้วจะไม่มีใครมาอ่านต่อ
  // เรียกตอนเปิดเซิร์ฟเวอร์จาก main.ts อาจารย์จะได้ไม่เห็นว่ากำลังอ่านค้างอยู่ตลอด
  async failStaleOcr(): Promise<void> {
    await this.repo.failStaleOcr(new Date()).catch((error: unknown) => {
      this.logger.warn(`ปรับสถานะใบลาที่อ่านค้างไม่สำเร็จ: ${String(error)}`);
    });
  }

  listSessions(user: AppUser): Promise<LeaveSessionOption[]> {
    if (user.role !== 'student' || !user.studentId)
      throw new AppError(
        403,
        'STUDENT_ONLY',
        'ดูคาบเรียนได้เฉพาะบัญชีนักศึกษา',
      );
    return this.repo.listEligibleSessions(user.id);
  }

  async review(
    user: AppUser,
    requestId: string,
    decision: 'approved' | 'rejected',
    rawNote?: unknown,
    replaceCheckIn?: unknown,
  ) {
    if (user.role !== 'teacher') {
      throw new AppError(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ตรวจคำขอลา');
    }
    const reviewNote = parseReviewNote(rawNote);
    if (!UUID.test(requestId))
      throw new AppError(404, 'LEAVE_REQUEST_NOT_FOUND', 'ไม่พบคำขอลา');
    // อนุมัติแล้วผลเช็กชื่อเปลี่ยนเป็นลาและแก้กลับไม่ได้ อาจารย์ต้องเห็นผลเดิมก่อน
    if (decision === 'approved' && replaceCheckIn !== true && await this.repo.checkInOf(requestId, user.id))
      throw new AppError(409, 'ALREADY_CHECKED_IN', 'นักศึกษาเช็กชื่อคาบนี้แล้ว ตรวจก่อนอนุมัติ');
    try {
      await this.repo.reviewRequest(
        requestId,
        user.id,
        decision,
        reviewNote,
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === 'LEAVE_REQUEST_NOT_FOUND'
      ) {
        throw new AppError(404, 'LEAVE_REQUEST_NOT_FOUND', 'ไม่พบคำขอลา');
      }
      if (
        error instanceof Error &&
        error.message === 'LEAVE_REQUEST_NOT_PENDING'
      ) {
        throw new AppError(
          409,
          'LEAVE_REQUEST_NOT_PENDING',
          'คำขอลานี้ถูกตรวจไปแล้ว',
        );
      }
      if (
        error instanceof Error &&
        error.message === 'LEAVE_REQUEST_FORBIDDEN'
      ) {
        throw new AppError(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ตรวจคำขอลาของวิชานี้');
      }
      throw error;
    }
    void this.notices.leaveReviewed(requestId);
    return { id: requestId, status: decision };
  }

  listMine(user: AppUser): Promise<LeaveRequestView[]> {
    if (user.role !== 'student' || !user.studentId)
      throw new AppError(403, 'STUDENT_ONLY', 'ดูคำขอลาได้เฉพาะบัญชีนักศึกษา');
    return this.repo.listByStudent(user.id);
  }

  async listForTeacher(user: AppUser, status?: 'pending'): Promise<LeaveRequestView[]> {
    if (user.role !== 'teacher') {
      throw new AppError(403, 'FORBIDDEN', 'ดูคิวตรวจคำขอลาได้เฉพาะอาจารย์');
    }
    const requests = await this.repo.listForTeacher(user.id, status);
    // อนุมัติแล้วเปลี่ยนไม่ได้อีก จึงดูผลเช็กชื่อเฉพาะใบที่ยังตรวจได้
    const open = requests.filter(({ status: is }) => is !== 'approved').map(({ sessionId, student }) => ({ sessionId, studentId: student.id }));
    const checkIns = open.length ? await this.repo.checkIns(open) : [];
    return requests.map((request) => {
      const { ocrText, student, documentDetails, session, createdAt } = request;
      const dates = checkLeaveDates(ocrText, documentDetails, session.onDate, createdAt);
      return {
        ...request,
        warnings: [...checkLeaveDocument(ocrText, student), ...(dates ? [dates] : [])],
        checkIn: request.status === 'approved' ? null
          : checkIns.find((item) => item.sessionId === request.sessionId && item.studentId === student.id) ?? null,
      };
    });
  }

  // เว็บถามซ้ำทุกไม่กี่วินาที จึงให้ฐานส่งมาเฉพาะใบที่รอตรวจ
  listPending(user: AppUser): Promise<LeaveRequestView[]> {
    return this.listForTeacher(user, 'pending');
  }

  async evidenceUrl(
    user: AppUser,
    requestId: string,
  ): Promise<{ url: string }> {
    if (user.role !== 'student' && user.role !== 'teacher') {
      throw new AppError(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ดูหลักฐานการลา');
    }
    if (!UUID.test(requestId))
      throw new AppError(404, 'LEAVE_REQUEST_NOT_FOUND', 'ไม่พบคำขอลา');
    try {
      return {
        url: await this.repo.signedEvidenceUrl(requestId, user.id, user.role),
      };
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === 'LEAVE_REQUEST_NOT_FOUND'
      ) {
        throw new AppError(404, 'LEAVE_REQUEST_NOT_FOUND', 'ไม่พบคำขอลา');
      }
      if (
        error instanceof Error &&
        error.message === 'LEAVE_REQUEST_FORBIDDEN'
      ) {
        throw new AppError(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ดูหลักฐานคำขอลานี้');
      }
      if (error instanceof Error && error.message === 'EVIDENCE_NOT_FOUND') {
        throw new AppError(404, 'EVIDENCE_NOT_FOUND', 'ไม่พบไฟล์หลักฐาน');
      }
      throw error;
    }
  }
}
