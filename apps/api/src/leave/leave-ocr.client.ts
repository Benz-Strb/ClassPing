import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';

export interface LeaveOcrResult {
  lines: { text: string; score: number | null }[];
  // กระดาษในรูปเล็กจนตัวอ่านอาจอ่านผิด
  far?: true;
}

export const FAR_PHOTO = 'ถ่ายไกลไป โปรดถ่ายใหม่';

const unavailable = () => new AppError(503, 'LEAVE_OCR_UNAVAILABLE', 'บริการอ่านข้อความหลักฐานยังไม่พร้อม กรุณาลองใหม่หรือกรอกเหตุผลเอง');

@Injectable()
export class LeaveOcrClient {
  private readonly logger = new Logger(LeaveOcrClient.name);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async readTimetableDocument(image: Buffer, mime: string): Promise<LeaveOcrResult> {
    try { return await this.readLeaveDocument(image, mime, '/schedules/ocr'); }
    catch (error) {
      if (error instanceof AppError && error.getStatus() === 503) throw new AppError(503, 'TIMETABLE_OCR_UNAVAILABLE', 'บริการอ่านตารางเรียนยังไม่พร้อม กรุณาลองใหม่');
      throw error;
    }
  }

  // บัตรนักศึกษาใช้ตัวอ่านเดียวกับใบลา (Typhoon ในเครื่อง) ภาพไม่ถูกเก็บ
  // แอปรอยืนยันตัวตนไม่เกิน 60 วิ เวลาที่เหลือเผื่อให้ตรวจหน้า
  async readCard(image: Buffer, mime: string): Promise<LeaveOcrResult> {
    try { return await this.readLeaveDocument(image, mime, '/leave/ocr?kind=card', 40_000); }
    catch (error) {
      if (error instanceof AppError && error.getStatus() === 503) throw new AppError(503, 'CARD_OCR_UNAVAILABLE', 'อ่านบัตรไม่ได้ตอนนี้ ลองใหม่อีกครั้ง');
      throw error;
    }
  }

  async readLeaveDocument(image: Buffer, mime: string, route = '/leave/ocr', timeoutMs = 110_000): Promise<LeaveOcrResult> {
    if (!this.config.leaveOcrServiceToken) {
      this.logger.warn('ยังไม่ได้ตั้ง LEAVE_OCR_SERVICE_TOKEN จึงไม่ได้เรียก Typhoon');
      throw unavailable();
    }
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(image)], { type: mime }), 'evidence');
    let response: Response;
    try {
      response = await fetch(`${this.config.leaveOcrServiceUrl ?? 'http://127.0.0.1:8002'}${route}`, {
        method: 'POST', body: form,
        headers: { 'X-OCR-Token': this.config.leaveOcrServiceToken },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      this.logger.warn(
        timedOut
          ? `Typhoon อ่าน ${route} ไม่เสร็จใน ${timeoutMs / 1000} วินาที`
          : `ต่อ Typhoon ไม่ได้ (${route}) ตรวจว่าเปิด services/ocr/run.sh แล้ว`,
      );
      throw unavailable();
    }
    const payload = await response.json().catch(() => null) as {
      data?: LeaveOcrResult; error?: { code?: string; message?: string };
    } | null;
    if (!response.ok) {
      if ([400, 413].includes(response.status)) {
        throw new AppError(response.status, 'INVALID_EVIDENCE', payload?.error?.message ?? 'อ่านไฟล์หลักฐานไม่ได้ กรุณาเลือกไฟล์ใหม่');
      }
      this.logger.warn(`Typhoon ตอบ ${response.status} (${route})${response.status === 401 ? ' LEAVE_OCR_SERVICE_TOKEN สองฝั่งไม่ตรงกัน' : ''}`);
      throw unavailable();
    }
    const lines = payload?.data?.lines;
    if (!Array.isArray(lines) || !lines.every(line => typeof line?.text === 'string' &&
      (line.score === null || (typeof line.score === 'number' && Number.isFinite(line.score))))) throw unavailable();
    return payload?.data?.far === true ? { lines, far: true } : { lines };
  }
}
