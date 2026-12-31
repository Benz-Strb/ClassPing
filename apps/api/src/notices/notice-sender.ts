import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { chunk } from '../common/chunk.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { RosterService } from '../courses/roster.service.js';
import { addDays, bangkokDate, bangkokTime, toInstant, weekdayOf } from '../sessions/plan-day.js';
import { classChange, examChange, stateOn } from './changes.js';
import { ExpoPush, type Outcome, type PushMessage } from './expo-push.js';
import { LiveSignal } from './live-signal.js';
import { noticeText, type NoticeData, type Slot } from './notice-text.js';
import { NoticesRepo, topicOf, type ExamBefore, type Job, type NewNotice, type Payloads } from './notices.repo.js';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const JOBS = 50;
// Expo รับครั้งละไม่เกินนี้
const MESSAGES = 100;
const MAX_TRIES = 3;
const KEEP_DAYS = 30;
// ปลุกแล้วรอแป๊บหนึ่ง คนเข้าห้องพร้อมกันจะได้ส่งรวมกัน
const WAKE_MS = 1_000;
const CHECKIN_LATE_MS = 30 * MINUTE_MS;
const TTL_SEC = 12 * 60 * 60;
const EVENING = '18:00';
const NIGHT = '21:00';

interface Draft {
  key: string;
  userIds: string[];
  courseId: string | null;
  data: NoticeData;
}

interface Ready {
  job: Job;
  draft: Draft;
}

const examSlot = (exam: Pick<ExamBefore, 'startsAt' | 'endsAt' | 'roomName'>): Slot => ({
  date: bangkokDate(new Date(exam.startsAt)),
  start: bangkokTime(new Date(exam.startsAt)),
  end: bangkokTime(new Date(exam.endsAt)),
  room: exam.roomName,
});

// start() เรียกจาก main.ts ที่เดียว
@Injectable()
export class NoticeSender implements OnModuleDestroy {
  private readonly logger = new Logger(NoticeSender.name);
  private timer?: NodeJS.Timeout;
  private waking?: NodeJS.Timeout;
  private wakeUntil = 0;
  private current: Promise<void> | null = null;
  private cleanedOn = '';
  private remindedOn = '';
  // เรื่องที่ส่งไปแล้ววันนี้ ถ้าบันทึกไม่ได้ รอบหน้าต้องไม่ส่งซ้ำ
  private readonly sent = new Set<string>();

  constructor(
    private readonly repo: NoticesRepo,
    private readonly push: ExpoPush,
    private readonly live: LiveSignal,
    private readonly roster: RosterService,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  start() {
    void this.run();
    this.timer = setInterval(() => void this.run(), MINUTE_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    clearTimeout(this.waking);
    this.timer = undefined;
  }

  // มีเรื่องที่ต้องบอกเมื่อครบเวลานี้ ไม่รอรอบนาที
  wake(afterMs = WAKE_MS) {
    if (!this.timer) return;
    this.wakeUntil = Math.max(this.wakeUntil, Date.now() + afterMs);
    if (!this.waking) this.sleep(afterMs);
  }

  private sleep(ms: number) {
    this.waking = setTimeout(() => {
      void (async () => {
        await this.current;
        this.waking = undefined;
        if (!this.timer) return;
        // ระหว่างรอมีเรื่องที่ครบเวลาทีหลังอีก
        const left = this.wakeUntil - Date.now();
        if (left > 0) this.sleep(left);
        await this.run();
      })();
    }, ms);
    this.waking.unref();
  }

  run(): Promise<void> {
    this.current ??= this.round().finally(() => {
      this.current = null;
    });
    return this.current;
  }

  private async round() {
    try {
      await this.daily();
    } catch (error) {
      this.logger.warn(`งานประจำวันของแจ้งเตือนไม่สำเร็จ: ${String(error)}`);
    }
    try {
      const dead = await this.push.deadTokens();
      if (dead.length) await this.repo.dropDevices(dead);
      let jobs: Job[];
      do {
        jobs = await this.repo.claim(this.now(), JOBS);
        if (jobs.length) await this.handle(jobs);
      } while (jobs.length === JOBS);
    } catch (error) {
      this.logger.warn(`ส่งแจ้งเตือนไม่สำเร็จ: ${String(error)}`);
    }
  }

  private async daily() {
    const now = this.now();
    const today = bangkokDate(now);
    if (this.cleanedOn !== today) {
      await this.repo.removeBefore(new Date(now.getTime() - KEEP_DAYS * DAY_MS));
      this.sent.clear();
      this.cleanedOn = today;
    }
    const time = bangkokTime(now);
    if (this.remindedOn === today || time < EVENING || time >= NIGHT) return;
    const date = addDays(today, 1);
    for (const exam of await this.repo.examsOn(date)) {
      await this.repo.queue(
        `exam_tomorrow:${exam.id}`,
        'exam_tomorrow',
        { examId: exam.id, courseId: exam.courseId, date, at: now.toISOString() },
        now,
      );
    }
    this.remindedOn = today;
  }

  // แยกไว้ให้เทสต์กับฐานข้อมูลจริงทำเฉพาะงานของตัวเอง
  async handle(jobs: Job[]): Promise<void> {
    const now = this.now();
    const finished: Job[] = [];
    const ready: Ready[] = [];
    // คาบเดียวกันเช็กชื่อพร้อมกันหลายคน ถามครั้งเดียว
    const sessions = new Map<string, ReturnType<NoticesRepo['session']>>();
    for (const job of jobs) {
      try {
        const draft = await this.compose(job, now, sessions);
        if (!draft?.userIds.length) finished.push(job);
        else ready.push({ job, draft });
      } catch (error) {
        await this.again(job, error, finished);
      }
    }

    const saved = await this.save(ready, now, finished);
    if (saved.length) {
      try {
        const late = new Set(saved.filter(({ job }) => tooLate(job, now)).map(({ draft }) => draft.key));
        const failed = await this.deliver(saved.map(({ draft }) => draft.key), late, now);
        for (const { job, draft } of saved) {
          if (failed.has(draft.key)) await this.again(job, 'ส่งไปที่ Expo ไม่ได้', finished);
          else finished.push(job);
        }
      } catch (error) {
        for (const { job } of saved) await this.again(job, error, finished);
      }
    }
    if (finished.length) await this.repo.finish(finished.map(({ id }) => id));
  }

  // คืนงานที่ลงรายการในแอปได้แล้ว
  private async save(ready: Ready[], now: Date, finished: Job[]): Promise<Ready[]> {
    if (!ready.length) return [];
    const add = (part: Ready[]) =>
      this.repo.add(
        part.flatMap(({ draft }) =>
          draft.userIds.map((userId): NewNotice => ({ userId, key: draft.key, courseId: draft.courseId, data: draft.data })),
        ),
        now,
      );
    try {
      await add(ready);
      return ready;
    } catch {
      // บัญชีเดียวที่เพิ่งถูกลบทำให้บันทึกไม่ได้ทั้งก้อน แยกทีละงาน คนอื่นจะได้ไม่พลาด
      const saved: Ready[] = [];
      for (const one of ready) {
        try {
          await add([one]);
          saved.push(one);
        } catch (error) {
          await this.again(one.job, error, finished);
        }
      }
      return saved;
    }
  }

  // คืน key ที่ยังส่งไม่ครบทุกคน คนที่มีหลายเครื่อง ถึงเครื่องเดียวก็พอ
  private async deliver(keys: string[], late: Set<string>, now: Date): Promise<Set<string>> {
    const waiting = await this.repo.waiting([...new Set(keys)]);
    if (!waiting.length) return new Set();
    void this.live.tell(waiting.map(({ userId }) => userId));
    const devices = await this.repo.devices([...new Set(waiting.map(({ userId }) => userId))]);
    const messages: { noticeId: string; message: PushMessage }[] = [];
    for (const notice of waiting) {
      if (late.has(notice.key) || this.sent.has(notice.id)) continue;
      const { kind } = notice.data;
      for (const device of devices) {
        if (device.userId !== notice.userId || device.off.includes(topicOf(kind))) continue;
        messages.push({
          noticeId: notice.id,
          message: {
            to: device.token,
            ...noticeText(notice.data, device.language),
            ttl: kind === 'checkin' ? CHECKIN_LATE_MS / 1000 : TTL_SEC,
            data: { id: notice.id, kind, courseId: notice.courseId },
          },
        });
      }
    }

    const left = new Set(waiting.map(({ id }) => id));
    const failed = new Set<string>();
    const gone: string[] = [];
    // บันทึกทีละชุดที่ส่ง เซิร์ฟเวอร์ดับกลางทางจะได้ไม่ส่งซ้ำทั้งหมด
    const mark = async (ids: string[]) => {
      const fresh = [...new Set(ids)].filter((id) => left.delete(id));
      if (!fresh.length) return;
      for (const id of fresh) this.sent.add(id);
      await this.repo.pushed(fresh, now);
    };
    for (const part of chunk(messages, MESSAGES)) {
      const results = await this.push.send(part.map(({ message }) => message)).catch((error: unknown) => {
        this.logger.warn(`ส่งแจ้งเตือน ${part.length} ข้อความไม่สำเร็จ: ${String(error)}`);
        return part.map((): Outcome => 'failed');
      });
      part.forEach(({ noticeId, message }, n) => {
        if (results[n] === 'failed') failed.add(noticeId);
        if (results[n] === 'gone') gone.push(message.to);
      });
      await mark(part.filter((_, n) => results[n] === 'ok').map(({ noticeId }) => noticeId));
    }
    // ที่เหลือไม่มีเครื่องให้ส่ง ปิดเรื่องนั้นไว้ หรือช้าเกินไปแล้ว
    await mark([...left].filter((id) => !failed.has(id)));
    if (gone.length) await this.repo.dropDevices(gone);
    return new Set(waiting.filter(({ id }) => left.has(id)).map(({ key }) => key));
  }

  private async again(job: Job, reason: unknown, finished: Job[]) {
    if (job.tries >= MAX_TRIES) {
      this.logger.warn(`เลิกส่งแจ้งเตือนเรื่อง ${job.kind} หลังลอง ${job.tries} ครั้ง: ${String(reason)}`);
      finished.push(job);
      return;
    }
    const at = new Date(this.now().getTime() + job.tries * MINUTE_MS);
    // บันทึกไม่ได้ก็ไม่เป็นไร อีก 5 นาทีงานจะกลับมาเอง
    await this.repo.retryAt(job.id, at).catch(() => undefined);
  }

  private compose(
    job: Job,
    now: Date,
    sessions: Map<string, ReturnType<NoticesRepo['session']>>,
  ): Promise<Draft | null> {
    switch (job.kind) {
      case 'checkin':
        return this.checkIn(job.payload, sessions);
      case 'leave':
        return this.leave(job.id, job.payload);
      case 'class':
        return this.classChanged(job.id, job.payload, now);
      case 'exam':
        return this.examChanged(job.id, job.payload, now);
      case 'exam_tomorrow':
        return this.examTomorrow(job.payload, now);
    }
  }

  private async checkIn(
    p: Payloads['checkin'],
    sessions: Map<string, ReturnType<NoticesRepo['session']>>,
  ): Promise<Draft | null> {
    if (!sessions.has(p.sessionId)) sessions.set(p.sessionId, this.repo.session(p.sessionId));
    const session = await sessions.get(p.sessionId)!;
    if (!session) return null;
    return {
      key: `checkin:${p.sessionId}:${p.studentId}`,
      userIds: [p.studentId],
      courseId: p.courseId,
      data: { kind: 'checkin', code: session.code, exam: session.exam, time: p.time, late: p.late },
    };
  }

  private async leave(id: number, p: Payloads['leave']): Promise<Draft | null> {
    const codes = [...new Set(await this.repo.leaveCodes(p.ids))].sort();
    if (!codes.length) return null;
    return { key: `job:${id}`, userIds: [p.studentId], courseId: null, data: { kind: 'leave', codes } };
  }

  private async classChanged(id: number, p: Payloads['class'], now: Date): Promise<Draft | null> {
    const found = await this.repo.classOn(p.scheduleId, p.date);
    // แก้ตารางประจำสัปดาห์จนวันนั้นไม่มีเรียนแล้ว
    if (!found || found.weekday !== weekdayOf(p.date)) return null;
    const after = stateOn(found.schedule, found.change);
    const change = classChange(p.before, after, stateOn(found.schedule, null)!);
    if (!change) return null;
    const { start, end, roomId } = (after ?? p.before)!;
    // งดกะทันหันหลังเริ่มคาบก็ยังต้องบอก
    if (toInstant(p.date, end) <= now) return null;
    const code = await this.repo.courseCode(p.courseId);
    if (!code) return null;
    return {
      key: `job:${id}`,
      userIds: await this.roster.accountIds(p.courseId),
      courseId: p.courseId,
      data: { kind: 'class', code, change, slot: { date: p.date, start, end, room: found.rooms[roomId] ?? '' } },
    };
  }

  private async examChanged(id: number, p: Payloads['exam'], now: Date): Promise<Draft | null> {
    const after = await this.repo.exam(p.examId);
    const change = examChange(p.before, after);
    if (!change) return null;
    const shown = (after ?? p.before)!;
    if (new Date(shown.endsAt) <= now) return null;
    const code = await this.repo.courseCode(p.courseId);
    if (!code) return null;
    return {
      key: `job:${id}`,
      userIds: await this.roster.accountIds(p.courseId),
      courseId: p.courseId,
      data: { kind: 'exam', code, change, title: shown.title, slot: examSlot(shown) },
    };
  }

  private async examTomorrow(p: Payloads['exam_tomorrow'], now: Date): Promise<Draft | null> {
    const exam = await this.repo.exam(p.examId);
    if (!exam || exam.onDate !== p.date || p.date !== addDays(bangkokDate(now), 1)) return null;
    const code = await this.repo.courseCode(p.courseId);
    if (!code) return null;
    return {
      key: `exam_tomorrow:${p.examId}:${p.date}`,
      userIds: await this.roster.accountIds(p.courseId),
      courseId: p.courseId,
      data: { kind: 'exam_tomorrow', code, title: exam.title, slot: examSlot(exam) },
    };
  }
}

// เซิร์ฟเวอร์เพิ่งกลับมา บอกว่าเช็กชื่อแล้วตอนนี้จะงง ให้ไปดูในแอปแทน
const tooLate = ({ kind, payload }: Job, now: Date) =>
  kind === 'checkin' && now.getTime() - Date.parse(payload.at) > CHECKIN_LATE_MS;
