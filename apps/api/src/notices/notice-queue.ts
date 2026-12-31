import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../common/clock.js';
import { bangkokTime } from '../sessions/plan-day.js';
import type { ClassState } from './changes.js';
import { NoticeSender } from './notice-sender.js';
import type { NoticeKind } from './notice-text.js';
import { NoticesRepo, type ExamBefore, type Payloads } from './notices.repo.js';

// ใบลา อาจารย์กดหลายใบติดกัน จะได้รวมเป็นข้อความเดียว
const LEAVE_WAIT_MS = 3_000;
const WAIT_MS = 1_000;

// ฝากเรื่องที่ต้องบอกนักศึกษา เรียกแล้วไม่ต้องรอ และไม่ throw งานหลักต้องไม่พังเพราะแจ้งเตือน
@Injectable()
export class NoticeQueue {
  private readonly logger = new Logger(NoticeQueue.name);

  constructor(
    private readonly repo: NoticesRepo,
    private readonly sender: NoticeSender,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  checkedIn(entry: {
    sessionId: string;
    courseId: string;
    studentId: string;
    status: 'present' | 'late';
    seenAt: Date;
  }): Promise<void> {
    return this.quietly(async () => {
      const now = this.now();
      const { sessionId, courseId, studentId, status, seenAt } = entry;
      await this.repo.queue(
        `checkin:${sessionId}:${studentId}`,
        'checkin',
        { sessionId, courseId, studentId, time: bangkokTime(seenAt), late: status === 'late', at: now.toISOString() },
        now,
      );
      this.sender.wake();
    });
  }

  leaveReviewed(requestId: string): Promise<void> {
    return this.quietly(async () => {
      const studentId = await this.repo.leaveStudent(requestId);
      if (studentId) await this.soon(`leave:${studentId}`, 'leave', { studentId, ids: [requestId], at: this.now().toISOString() }, LEAVE_WAIT_MS);
    });
  }

  // before คือสภาพของวันนั้นก่อนแก้ ตอนส่งจะเทียบกับสภาพล่าสุด
  classChanged(change: { scheduleId: string; courseId: string; date: string; before: ClassState }): Promise<void> {
    return this.quietly(() =>
      this.soon(`class:${change.scheduleId}:${change.date}`, 'class', { ...change, at: this.now().toISOString() }),
    );
  }

  // before ว่าง = เพิ่งเพิ่ม
  examChanged(change: { examId: string; courseId: string; before: ExamBefore | null }): Promise<void> {
    return this.quietly(() =>
      this.soon(`exam:${change.examId}`, 'exam', { ...change, at: this.now().toISOString() }),
    );
  }

  private async soon<K extends NoticeKind>(key: string, kind: K, payload: Payloads[K], waitMs = WAIT_MS) {
    await this.repo.queue(key, kind, payload, new Date(this.now().getTime() + waitMs));
    this.sender.wake(waitMs);
  }

  private async quietly(job: () => Promise<void>) {
    try {
      await job();
    } catch (error) {
      this.logger.warn(`ฝากแจ้งเตือนไม่สำเร็จ: ${String(error)}`);
    }
  }
}
