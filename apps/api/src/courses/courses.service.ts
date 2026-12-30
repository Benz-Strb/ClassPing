import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../common/app-error.js';
import { parseBody } from '../common/validate.js';
import type { AppUser } from '../users/users.service.js';
import { COURSES_REPO, type Course, type CourseRules, type CoursesRepo } from './courses.repo.js';

export const DEFAULT_RULES: CourseRules = {
  lateAfterMin: 15,
  absentAfterMin: null,
  outOfRoomLimitMin: 15,
  maxMissed: null,
};

const code = z
  .string({ error: 'กรุณาใส่รหัสวิชา' })
  .trim()
  .min(1, { error: 'กรุณาใส่รหัสวิชา' })
  .max(30, { error: 'รหัสวิชายาวเกิน 30 ตัว' })
  .transform((v) => v.toUpperCase());
const name = z
  .string({ error: 'กรุณาใส่ชื่อวิชา' })
  .trim()
  .min(1, { error: 'กรุณาใส่ชื่อวิชา' })
  .max(200, { error: 'ชื่อวิชายาวเกิน 200 ตัว' });
const section = z
  .string()
  .trim()
  .max(30, { error: 'กลุ่มเรียนยาวเกิน 30 ตัว' })
  .nullish()
  .transform((v) => v || null);

const teacherId = z.uuid({ error: 'กรุณาเลือกอาจารย์ผู้สอน' }).optional();
const createSchema = z.object({ code, name, section, teacherId });
const updateSchema = z.object({
  code: code.optional(),
  name: name.optional(),
  section: section.optional(),
  teacherId,
});

const minutes = (label: string, min: number) =>
  z
    .number({ error: `${label}ต้องเป็นตัวเลข` })
    .int({ error: `${label}ต้องเป็นจำนวนนาทีเต็ม` })
    .min(min, { error: `${label}ใส่ได้ ${min} ถึง 240 นาที` })
    .max(240, { error: `${label}ใส่ได้ ${min} ถึง 240 นาที` });

const rulesSchema = z
  .object({
    lateAfterMin: minutes('เวลาตัดสาย', 0),
    absentAfterMin: minutes('เวลาตัดขาด', 1).nullable(),
    outOfRoomLimitMin: minutes('เวลานอกห้อง', 1),
    maxMissed: z
      .number({ error: 'จำนวนครั้งที่ขาดและลาได้ต้องเป็นตัวเลข' })
      .int({ error: 'จำนวนครั้งที่ขาดและลาได้ต้องเป็นจำนวนเต็ม' })
      .min(0, { error: 'จำนวนครั้งที่ขาดและลาได้ใส่ได้ 0 ถึง 100 ครั้ง' })
      .max(100, { error: 'จำนวนครั้งที่ขาดและลาได้ใส่ได้ 0 ถึง 100 ครั้ง' })
      .nullable(),
  })
  .refine((r) => r.absentAfterMin === null || r.absentAfterMin > r.lateAfterMin, {
    error: 'เวลาตัดขาดต้องมากกว่าเวลาตัดสาย',
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notFound = () => new AppError(404, 'COURSE_NOT_FOUND', 'ไม่พบวิชานี้');

@Injectable()
export class CoursesService {
  constructor(@Inject(COURSES_REPO) private readonly repo: CoursesRepo) {}

  listFor(user: AppUser): Promise<Course[]> {
    return user.role === 'admin' ? this.repo.listAll() : this.repo.listByTeacher(user.id);
  }

  async create(user: AppUser, body: unknown): Promise<Course> {
    const input = parseBody(createSchema, body);
    if (user.role === 'admin' && !input.teacherId) {
      throw new AppError(400, 'TEACHER_REQUIRED', 'กรุณาเลือกอาจารย์ผู้สอน');
    }
    await this.checkTeacher(user, input.teacherId);
    const course = await this.repo.insert({ ...input, teacherId: input.teacherId ?? user.id });
    await this.repo.saveRules(course.id, DEFAULT_RULES);
    return course;
  }

  // วิชาของคนอื่นตอบเหมือนหาไม่เจอ
  async getOwned(user: AppUser, courseId: string): Promise<Course> {
    if (!UUID.test(courseId)) throw notFound();
    const course = await this.repo.findById(courseId);
    if (!course || (user.role !== 'admin' && course.teacherId !== user.id)) throw notFound();
    return course;
  }

  async update(user: AppUser, courseId: string, body: unknown): Promise<Course> {
    await this.getOwned(user, courseId);
    const input = parseBody(updateSchema, body);
    await this.checkTeacher(user, input.teacherId);
    return this.repo.update(courseId, input);
  }

  async remove(user: AppUser, courseId: string): Promise<void> {
    await this.getOwned(user, courseId);
    if (!(await this.repo.remove(courseId))) throw notFound();
  }

  private async checkTeacher(user: AppUser, teacherId: string | undefined): Promise<void> {
    if (teacherId === undefined) return;
    if (user.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'เฉพาะแอดมินที่มอบหมายผู้สอนได้');
    if (!(await this.repo.isTeacher(teacherId))) {
      throw new AppError(400, 'INVALID_TEACHER', 'บัญชีผู้สอนต้องเป็นอาจารย์');
    }
  }

  async getRules(user: AppUser, courseId: string): Promise<CourseRules> {
    await this.getOwned(user, courseId);
    return (await this.repo.getRules(courseId)) ?? DEFAULT_RULES;
  }

  async setRules(user: AppUser, courseId: string, body: unknown): Promise<CourseRules> {
    await this.getOwned(user, courseId);
    return this.repo.saveRules(courseId, parseBody(rulesSchema, body));
  }
}
