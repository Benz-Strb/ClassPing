import { Inject, Injectable } from '@nestjs/common';
import { checkLeaveDocument } from './leave-check.js';
import { documentDetailsSchema, extractLeaveDraft } from './leave-draft.js';
import { parseBody } from '../common/validate.js';
import { randomUUID } from 'node:crypto';
import { AppError } from '../common/app-error.js';
import { looksLike } from '../common/image-type.js';
import { LeaveOcrClient } from './leave-ocr.client.js';
import { writeOcrTextLog } from '../common/ocr-text-log.js';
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

export function extractLeaveReason(text: string): string {
  return extractLeaveDraft(text).reason;
}

@Injectable()
export class LeaveService {
  constructor(
    @Inject(LEAVE_REPO) private readonly repo: LeaveRepo,
    private readonly ocr: LeaveOcrClient,
  ) {}

  private validateEvidence(
    evidence?: LeaveEvidence,
  ): asserts evidence is LeaveEvidence {
    if (!evidence)
      throw new AppError(400, 'EVIDENCE_REQUIRED', 'กรุณาแนบหลักฐานการลา');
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
      throw new AppError(400, 'BAD_REQUEST', 'กรุณาเลือกคาบที่ต้องการลา');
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
    const text = ocr.lines
      .map((line) => line.text)
      .join('\n')
      .trim();
    await writeOcrTextLog(user, 'ใบลา', ocr.lines.map((line) => line.text).join('\n'));
    return { text, ...extractLeaveDraft(text), warnings: checkLeaveDocument(text, user) };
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
      throw new AppError(400, 'BAD_REQUEST', 'กรุณาเลือกคาบที่ต้องการลา 1–30 คาบ');
    const sessionIds = [...new Set(selected.map(id => id.toLowerCase()))];
    const [sessionId] = sessionIds;
    const cleanReason = typeof reason === 'string' ? reason.trim() : '';
    if (!cleanReason)
      throw new AppError(400, 'REASON_REQUIRED', 'กรุณาระบุเหตุผลการลา');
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
          ocrText: '',
          ocrStatus: 'pending',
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
      void this.readOcrLater(requestIds, evidence, user);
      return { id: requestIds[0], requestIds, status: 'pending', ocrStatus: 'pending' };
    }

    let request;
    try {
      request = await this.repo.createRequest({
        studentId: user.id,
        sessionId,
        reason: cleanReason,
        documentDetails: details,
        ocrText: '',
        ocrStatus: 'pending',
      });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === 'LEAVE_REQUEST_DUPLICATE'
      ) {
        throw new AppError(
          409,
          'LEAVE_REQUEST_DUPLICATE',
          'ส่งคำขอลาสำหรับคาบนี้แล้ว',
        );
      }
      throw error;
    }
    const path = `${user.id}/${request.id}-${randomUUID()}.${EXTENSIONS[evidence.mimetype]}`;
    try {
      await this.repo.uploadEvidence(path, evidence.buffer, evidence.mimetype);
      await this.repo.createAttachment({
        requestId: request.id,
        path,
        fileName: evidence.originalname,
        mime: evidence.mimetype,
        size: evidence.size,
      });
    } catch (error) {
      await this.repo.deleteEvidence(path).catch(() => undefined);
      await this.repo.deleteRequest(request.id).catch(() => undefined);
      throw error;
    }

    // OCR อ่านทั้งใบใช้เวลานาน ไม่ให้นักศึกษารอ อ่านต่อเบื้องหลังแล้วเก็บไว้ให้อาจารย์ดู
    void this.readOcrLater([request.id], evidence, user);
    return { id: request.id, status: 'pending', ocrStatus: 'pending' };
  }

  private async readOcrLater(requestIds: string[], evidence: LeaveEvidence, user: AppUser) {
    try {
      const ocr = await this.ocr.readLeaveDocument(evidence.buffer, evidence.mimetype);
      await writeOcrTextLog(user, 'ใบลา', ocr.lines.map((line) => line.text).join('\n'));
      const text = ocr.lines.map((line) => line.text).join('\n');
      await Promise.all(requestIds.map(id => this.repo.saveOcrResult(id, text, 'completed')));
    } catch {
      // OCR เป็นข้อมูลช่วยตรวจ อาจารย์ยังดูรูปหลักฐานเองได้เมื่อบริการล่ม
      await Promise.allSettled(requestIds.map(id => this.repo.saveOcrResult(id, '', 'failed')));
    }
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
  ) {
    if (user.role !== 'teacher') {
      throw new AppError(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ตรวจคำขอลา');
    }
    const reviewNote = parseReviewNote(rawNote);
    if (!UUID.test(requestId))
      throw new AppError(404, 'LEAVE_REQUEST_NOT_FOUND', 'ไม่พบคำขอลา');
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
    return { id: requestId, status: decision };
  }

  async listStatuses(user: AppUser) {
    if (user.role !== 'admin') {
      throw new AppError(403, 'FORBIDDEN', 'ดูภาพรวมสถานะได้เฉพาะผู้ดูแลระบบ');
    }
    const statuses = await this.repo.listStatuses();
    return statuses.map(({ id, status, createdAt, reviewedAt }) => ({ id, status, createdAt, reviewedAt }));
  }

  listMine(user: AppUser): Promise<LeaveRequestView[]> {
    if (user.role !== 'student' || !user.studentId)
      throw new AppError(403, 'STUDENT_ONLY', 'ดูคำขอลาได้เฉพาะบัญชีนักศึกษา');
    return this.repo.listByStudent(user.id);
  }

  async listForTeacher(user: AppUser): Promise<LeaveRequestView[]> {
    if (user.role !== 'teacher') {
      throw new AppError(403, 'FORBIDDEN', 'ดูคิวตรวจคำขอลาได้เฉพาะอาจารย์');
    }
    const requests = await this.repo.listForTeacher(user.id);
    return requests.map((request) => ({ ...request, warnings: checkLeaveDocument(request.ocrText, request.student) }));
  }

  async listPending(user: AppUser): Promise<LeaveRequestView[]> {
    const requests = await this.listForTeacher(user);
    return requests.filter((request) => request.status === 'pending');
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
