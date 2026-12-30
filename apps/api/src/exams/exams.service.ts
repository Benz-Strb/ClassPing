import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../common/app-error.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { parseBody } from '../common/validate.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { CoursesService } from '../courses/courses.service.js';
import { NoticeQueue } from '../notices/notice-queue.js';
import { RoomsRepo } from '../rooms/rooms.repo.js';
import { SCHEDULES_REPO, type SchedulesRepo } from '../schedules/schedules.repo.js';
import {
  checkTimes,
  MAX_AHEAD_DAYS,
  roomConflict,
  roomId,
  sessionStarted,
  time,
  timeConflict,
  UUID,
} from '../schedules/schedules.service.js';
import {
  addDays,
  bangkokDate,
  bangkokTime,
  cameraOpened,
  isDate,
  overlaps,
  planDay,
  toInstant,
  weekdayOf,
} from '../sessions/plan-day.js';
import { SessionsService } from '../sessions/sessions.service.js';
import type { AppUser } from '../users/users.service.js';
import {
  EXAMS_REPO,
  type ExamRow,
  type ExamsRepo,
  type NewExam,
  type Person,
} from './exams.repo.js';

export interface ExamView {
  id: string;
  title: string;
  onDate: string;
  start: string;
  end: string;
  startsAt: string;
  endsAt: string;
  room: { id: string; name: string };
  lateAfterMin: number;
  absentAfterMin: number | null;
  outOfRoomLimitMin: number;
  proctors: Person[];
  // กล้องเปิดแล้ว แก้ได้แค่คนคุมสอบ
  locked: boolean;
}

const MAX_MINUTES = 240;
const MAX_PROCTORS = 20;

const minutes = (label: string, min: number) =>
  z
    .number({ error: `${label}ต้องเป็นตัวเลข` })
    .int({ error: `${label}ต้องเป็นจำนวนนาทีเต็ม` })
    .min(min, { error: `${label}ใส่ได้ ${min} ถึง ${MAX_MINUTES} นาที` })
    .max(MAX_MINUTES, { error: `${label}ใส่ได้ ${min} ถึง ${MAX_MINUTES} นาที` });

const examSchema = z
  .object({
    title: z
      .string({ error: 'ใส่ชื่อการสอบ' })
      .trim()
      .min(1, { error: 'ใส่ชื่อการสอบ' })
      .max(100, { error: 'ชื่อการสอบยาวไม่เกิน 100 ตัวอักษร' }),
    date: z.string({ error: 'เลือกวันสอบ' }).refine(isDate, { error: 'วันที่ไม่ถูกต้อง' }),
    start: time,
    end: time,
    roomId,
    lateAfterMin: minutes('เวลาตัดสาย', 0),
    absentAfterMin: minutes('เวลาตัดขาด', 1).nullable(),
    outOfRoomLimitMin: minutes('เวลานอกห้อง', 1),
    proctorIds: z
      .array(z.string(), { error: 'ข้อมูลคนคุมสอบไม่ถูกต้อง' })
      .max(MAX_PROCTORS, { error: `คนคุมสอบได้ไม่เกิน ${MAX_PROCTORS} คน` })
      .default([]),
    // อาจารย์ยืนยันแล้วว่าให้คาบสอบแทนคาบเรียนที่ทับในวันนั้น
    replaceClasses: z.boolean({ error: 'ข้อมูลที่ส่งมาไม่ถูกต้อง' }).default(false),
  })
  .refine((e) => e.absentAfterMin === null || e.absentAfterMin > e.lateAfterMin, {
    error: 'เวลาตัดขาดต้องมากกว่าเวลาตัดสาย',
  });

type ExamInput = z.infer<typeof examSchema>;

const examNotFound = () => new AppError(404, 'EXAM_NOT_FOUND', 'ไม่พบคาบสอบนี้');

type Slot = { startsAt: Date; endsAt: Date };

// แถวคาบที่ตรงกับตารางจะมาซ้ำกับคาบจากตาราง
const uniqueTimes = <T extends Slot>(list: T[]): T[] =>
  list.filter(
    (a, i) =>
      list.findIndex(
        (b) =>
          b.startsAt.getTime() === a.startsAt.getTime() &&
          b.endsAt.getTime() === a.endsAt.getTime(),
      ) === i,
  );

const beforeChange = (exam: ExamRow) => ({
  title: exam.title,
  startsAt: exam.startsAt.toISOString(),
  endsAt: exam.endsAt.toISOString(),
  roomId: exam.roomId,
  roomName: exam.roomName,
});

@Injectable()
export class ExamsService {
  private readonly logger = new Logger(ExamsService.name);

  constructor(
    private readonly courses: CoursesService,
    private readonly rooms: RoomsRepo,
    @Inject(SCHEDULES_REPO) private readonly schedules: SchedulesRepo,
    @Inject(EXAMS_REPO) private readonly repo: ExamsRepo,
    @Inject(SessionsService)
    private readonly sessions: Pick<SessionsService, 'clearClassesFor' | 'syncCourse'>,
    @Inject(CLOCK) private readonly now: Clock,
    @Inject(NoticeQueue) private readonly notices: Pick<NoticeQueue, 'examChanged'>,
    @Optional() @Inject(APP_CONFIG) private readonly config?: AppConfig,
  ) {}

  async list(user: AppUser, courseId: string): Promise<ExamView[]> {
    await this.courses.getOwned(user, courseId);
    return (await this.repo.listByCourse(courseId)).map((e) => this.view(e));
  }

  async create(user: AppUser, courseId: string, body: unknown): Promise<ExamView> {
    await this.courses.getOwned(user, courseId);
    const input = parseBody(examSchema, body);
    const { exam, replaces, proctorIds } = await this.validate(courseId, input, null);
    let id = '';
    const save = async () => {
      id = await this.repo.insert(exam, proctorIds);
    };
    try {
      await (replaces ? this.sessions.clearClassesFor(courseId, exam, save) : save());
    } finally {
      // บันทึกไม่สำเร็จ คาบเรียนที่เอาออกไปแล้วก็กลับมา
      await this.sync(courseId);
    }
    void this.notices.examChanged({ examId: id, courseId, before: null });
    return this.view((await this.repo.findById(id))!);
  }

  async update(user: AppUser, examId: string, body: unknown): Promise<ExamView> {
    const current = await this.owned(user, examId);
    const input = parseBody(examSchema, body);

    if (this.locked(current)) {
      // กล้องเปิดแล้ว ผลเช็คชื่อผูกกับเวลานี้ เปลี่ยนได้แค่คนคุมสอบ
      const next = this.toExam(current.courseId, input);
      const same =
        next.title === current.title &&
        next.roomId === current.roomId &&
        next.startsAt.getTime() === current.startsAt.getTime() &&
        next.endsAt.getTime() === current.endsAt.getTime() &&
        next.lateAfterMin === current.lateAfterMin &&
        next.absentAfterMin === current.absentAfterMin &&
        next.outOfRoomLimitMin === current.outOfRoomLimitMin;
      if (!same) throw sessionStarted();
      await this.repo.setProctors(examId, await this.checkProctors(input.proctorIds));
    } else {
      const { exam, replaces, proctorIds } = await this.validate(current.courseId, input, examId);
      const save = async () => {
        await this.repo.update(examId, exam);
        await this.repo.setProctors(examId, proctorIds);
      };
      try {
        await (replaces ? this.sessions.clearClassesFor(current.courseId, exam, save) : save());
      } finally {
        await this.sync(current.courseId);
        // เวลาอาจเปลี่ยนไปแล้วแม้บันทึกคนคุมสอบไม่สำเร็จ ถ้าไม่มีอะไรเปลี่ยน ตัวส่งจะไม่ส่งเอง
        void this.notices.examChanged({
          examId,
          courseId: current.courseId,
          before: beforeChange(current),
        });
      }
    }
    return this.view((await this.repo.findById(examId))!);
  }

  async remove(user: AppUser, examId: string): Promise<void> {
    const current = await this.owned(user, examId);
    if (this.locked(current)) throw sessionStarted();
    await this.repo.remove(examId);
    // คาบเรียนที่เคยถูกแทนกลับมา
    await this.sync(current.courseId);
    void this.notices.examChanged({
      examId,
      courseId: current.courseId,
      before: beforeChange(current),
    });
  }

  // บันทึกไปแล้ว ถ้าสร้างคาบไม่สำเร็จ รอบทุกชั่วโมงจะสร้างให้เอง
  private async sync(courseId: string) {
    try {
      await this.sessions.syncCourse(courseId);
    } catch (error) {
      this.logger.warn(`สร้างคาบของวิชา ${courseId} ไม่สำเร็จ: ${String(error)}`);
    }
  }

  // ใช้ให้อาจารย์เลือกคนคุมสอบ
  listTeachers(): Promise<Person[]> {
    return this.repo.listTeachers();
  }

  private async owned(user: AppUser, examId: string): Promise<ExamRow> {
    if (!UUID.test(examId)) throw examNotFound();
    const exam = await this.repo.findById(examId);
    if (!exam) throw examNotFound();
    try {
      await this.courses.getOwned(user, exam.courseId);
    } catch (error) {
      if (error instanceof AppError && error.code === 'COURSE_NOT_FOUND') throw examNotFound();
      throw error;
    }
    return exam;
  }

  private async validate(courseId: string, input: ExamInput, selfId: string | null) {
    checkTimes(input.start, input.end, 'เวลาสอบ');
    const today = bangkokDate(this.now());
    if (input.date < today) {
      throw new AppError(400, 'DATE_IN_PAST', 'ตั้งคาบสอบย้อนหลังไม่ได้');
    }
    if (input.date > addDays(today, MAX_AHEAD_DAYS)) {
      throw new AppError(400, 'BAD_REQUEST', 'ตั้งล่วงหน้าได้ไม่เกิน 1 ปี');
    }
    const exam = this.toExam(courseId, input);
    if (cameraOpened(exam.startsAt, this.now(), this.config?.cameraOpenBeforeMin)) {
      throw sessionStarted();
    }
    if (!UUID.test(input.roomId) || !(await this.rooms.findById(input.roomId))) {
      throw new AppError(400, 'ROOM_NOT_FOUND', 'ไม่พบห้องนี้');
    }
    const proctorIds = await this.checkProctors(input.proctorIds);
    const replaced = await this.checkClash(exam, selfId);
    if (replaced.length && !input.replaceClasses) {
      const times = replaced
        .map((c) => `${bangkokTime(c.startsAt)}-${bangkokTime(c.endsAt)}`)
        .join(', ');
      throw new AppError(
        409,
        'REPLACES_CLASS',
        `คาบสอบนี้ทับคาบเรียน ${times} ของวันนั้น คาบเรียนจะถูกแทนด้วยคาบสอบ`,
      );
    }
    return { exam, replaces: replaced.length > 0, proctorIds };
  }

  private async checkProctors(ids: string[]): Promise<string[]> {
    const unique = [...new Set(ids)];
    const found = await this.repo.findUsers(unique.filter((id) => UUID.test(id)));
    const teachers = new Set(found.filter((u) => u.role === 'teacher').map((u) => u.id));
    if (unique.some((id) => !teachers.has(id))) {
      throw new AppError(400, 'NOT_A_TEACHER', 'คนคุมสอบต้องเป็นอาจารย์ที่เคยเข้าสู่ระบบแล้ว');
    }
    return unique;
  }

  // ทับห้องของวิชาอื่น หรือทับคาบสอบอื่นของวิชาเดียวกัน = ห้าม
  // ทับคาบเรียนของวิชาเดียวกัน = คืนรายการไว้ให้อาจารย์ยืนยันว่าจะแทน
  // ดูทั้งตารางและแถวคาบจริง แถวที่กล้องเปิดไปแล้วอาจไม่ตรงตาราง (เช่นลบตารางทีหลัง)
  private async checkClash(exam: NewExam, selfId: string | null): Promise<Slot[]> {
    const date = exam.onDate;
    const schedules = await this.schedules.listByWeekday(weekdayOf(date));
    const planned = planDay(date, schedules, await this.schedules.listOverridesOnDate(date)).map(
      (c) => ({
        ...c,
        courseCode: schedules.find((s) => s.id === c.scheduleId)?.courseCode ?? '',
      }),
    );
    const classes = [...planned, ...(await this.schedules.listClassSessionsOn(date))];
    const exams = (await this.schedules.listExamsBetween(date, date)).filter(
      (e) => e.id !== selfId,
    );
    const replaced = uniqueTimes(
      classes.filter((c) => c.courseId === exam.courseId && overlaps(c, exam)),
    );
    const slots = [...classes.filter((c) => c.courseId !== exam.courseId), ...exams];
    const hit = slots.find(
      (s) => (s.roomId === exam.roomId || s.courseId === exam.courseId) && overlaps(s, exam),
    );
    if (!hit) return replaced;
    const start = bangkokTime(hit.startsAt);
    const end = bangkokTime(hit.endsAt);
    if (hit.roomId !== exam.roomId) throw timeConflict(start, end);
    const roomName = (await this.rooms.findById(exam.roomId))?.name ?? 'ห้องนี้';
    throw roomConflict(roomName, hit.courseCode, start, end);
  }

  private toExam(courseId: string, input: ExamInput): NewExam {
    return {
      courseId,
      title: input.title,
      onDate: input.date,
      startsAt: toInstant(input.date, input.start),
      endsAt: toInstant(input.date, input.end),
      roomId: input.roomId,
      lateAfterMin: input.lateAfterMin,
      absentAfterMin: input.absentAfterMin,
      outOfRoomLimitMin: input.outOfRoomLimitMin,
    };
  }

  private locked(exam: ExamRow) {
    return cameraOpened(exam.startsAt, this.now(), this.config?.cameraOpenBeforeMin);
  }

  private view(exam: ExamRow): ExamView {
    return {
      id: exam.id,
      title: exam.title,
      onDate: exam.onDate,
      start: bangkokTime(exam.startsAt),
      end: bangkokTime(exam.endsAt),
      startsAt: exam.startsAt.toISOString(),
      endsAt: exam.endsAt.toISOString(),
      room: { id: exam.roomId, name: exam.roomName },
      lateAfterMin: exam.lateAfterMin,
      absentAfterMin: exam.absentAfterMin,
      outOfRoomLimitMin: exam.outOfRoomLimitMin,
      proctors: exam.proctors,
      locked: this.locked(exam),
    };
  }
}
