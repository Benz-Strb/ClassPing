import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { looksLike } from '../common/image-type.js';
import { parseBody } from '../common/validate.js';
import { CoursesService } from '../courses/courses.service.js';
import { ROSTER_REPO, type RosterRepo } from '../courses/roster.repo.js';
import { LeaveOcrClient } from '../leave/leave-ocr.client.js';
import { writeOcrTextLog } from '../common/ocr-text-log.js';
import { RoomsRepo } from '../rooms/rooms.repo.js';
import {
  SchedulesService,
  checkTimes,
} from '../schedules/schedules.service.js';
import type { AppUser } from '../users/users.service.js';
import {
  extractTimetable,
  importSchema,
  normalizeCode,
  draftRowSchema,
  normalizeSection,
  type TimetableRow,
} from './timetable-draft.js';
import { TimetablesRepo, type MatchCourse } from './timetables.repo.js';
import { saveTimetableSchema, timetableExpiry } from './saved-timetable.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import {
  checkTimetableIdentity,
  documentCourses,
  inDocument,
  readTimetableProof,
  signTimetableIdentity,
  verifyTimetableIdentity,
} from './timetable-identity.js';

export interface TimetableFile {
  buffer: Buffer;
  size: number;
  mimetype: string;
}
export interface MatchResult {
  status: 'matched' | 'unmatched' | 'ambiguous';
  message: string;
  course: {
    id: string;
    code: string;
    name: string;
    section: string | null;
    teacherName: string;
  } | null;
}
const matchSchema = importSchema.extend({
  rows: draftRowSchema
    .pick({ courseCode: true, section: true, weekday: true, startTime: true, endTime: true })
    .array().min(1).max(100),
});

// รหัสวิชาและกลุ่มเดาได้ง่าย จึงต้องให้วันและเวลาเรียนตรงกับคาบในระบบด้วย
export function matchTimetableRow(
  row: Pick<TimetableRow, 'courseCode' | 'section' | 'weekday' | 'startTime' | 'endTime'>,
  candidates: MatchCourse[],
): MatchResult {
  const code = normalizeCode(row.courseCode);
  const section = normalizeSection(row.section);
  if (!code || !section)
    return { status: 'unmatched', message: 'กรุณาระบุรหัสวิชาและเลขกลุ่มเรียนให้ครบ', course: null };
  if (row.weekday === null || !/^\d{2}:\d{2}$/.test(row.startTime) || !/^\d{2}:\d{2}$/.test(row.endTime))
    return { status: 'unmatched', message: 'กรุณาระบุวันและเวลาเรียนให้ครบ', course: null };

  const sameKey = candidates.filter(course =>
    normalizeCode(course.code) === code && normalizeSection(course.section ?? '') === section,
  );
  const matches = sameKey.filter(course => course.schedules.some(slot =>
    slot.weekday === row.weekday && slot.startTime === row.startTime && slot.endTime === row.endTime,
  ));
  if (matches.length !== 1)
    return {
      status: matches.length ? 'ambiguous' : 'unmatched',
      message: matches.length
        ? 'พบหลายรายวิชาที่มีรหัสและกลุ่มเดียวกัน กรุณาติดต่ออาจารย์'
        : sameKey.length
          ? 'พบรายวิชาแล้ว แต่วันหรือเวลาเรียนไม่ตรงกับตารางของอาจารย์'
          : 'ยังไม่พบรายวิชาที่มีรหัสและกลุ่มเรียนตรงกัน',
      course: null,
    };
  const { schedules: _schedules, ...course } = matches[0];
  return { status: 'matched', message: 'รหัสวิชา กลุ่ม วันและเวลาเรียนตรงกัน', course };
}

@Injectable()
export class TimetablesService {
  constructor(
    private readonly ocr: LeaveOcrClient,
    private readonly courses: CoursesService,
    private readonly schedules: SchedulesService,
    private readonly rooms: RoomsRepo,
    private readonly repo: TimetablesRepo,
    @Inject(ROSTER_REPO) private readonly roster: RosterRepo,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private student(user: AppUser): string {
    if (user.role !== 'student' || !user.studentId)
      throw new AppError(
        403,
        'STUDENT_REQUIRED',
        'ต้องใช้บัญชีนักศึกษาที่มีรหัสนักศึกษา',
      );
    return user.studentId;
  }
  private staff(user: AppUser) {
    if (user.role !== 'teacher' && user.role !== 'admin')
      throw new AppError(403, 'FORBIDDEN', 'เฉพาะอาจารย์และผู้ดูแลระบบ');
  }
  async reset(user: AppUser) {
    this.student(user);
    await this.repo.reset(user.id);
    return { reset: true };
  }

  async saved(user: AppUser) {
    this.student(user);
    const saved = await this.repo.saved(user.id);
    if (!saved?.identity || !saved.ownershipProof) return null;
    const expiresAt = saved.expiresAt ?? timetableExpiry(new Date(saved.savedAt));
    if (Date.parse(expiresAt) <= Date.now()) return null;
    const { identity, courses } = readTimetableProof(user, saved.ownershipProof, this.config.supabaseServiceRoleKey, true);
    return {
      ...saved, expiresAt, identity,
      ownershipProof: signTimetableIdentity(user.id, identity, expiresAt, this.config.supabaseServiceRoleKey, courses),
    };
  }
  async save(user: AppUser, body: unknown) {
    this.student(user);
    const { rows, ownershipProof } = parseBody(saveTimetableSchema, body);
    const { identity, courses, expiresAt: proofExpiry } = readTimetableProof(user, ownershipProof, this.config.supabaseServiceRoleKey);
    const savedAt = new Date();
    const maximumExpiry = timetableExpiry(savedAt);
    const expiresAt = proofExpiry && Date.parse(proofExpiry) < Date.parse(maximumExpiry) ? proofExpiry : maximumExpiry;
    // Preserve signed document courses when saving reviewed rows.
    return this.repo.save(user.id, {
      rows, savedAt: savedAt.toISOString(), expiresAt, identity,
      ownershipProof: signTimetableIdentity(user.id, identity, expiresAt, this.config.supabaseServiceRoleKey, courses),
    });
  }
  async verifyOwner(user: AppUser, body: unknown) {
    this.student(user);
    const { ownershipProof } = parseBody(saveTimetableSchema.pick({ ownershipProof: true }), body);
    const identity = verifyTimetableIdentity(user, ownershipProof, this.config.supabaseServiceRoleKey);
    return { identity, ownershipProof };
  }
  private async readDocument(file?: TimetableFile) {
    if (!file)
      throw new AppError(400, 'DOCUMENT_REQUIRED', 'กรุณาเลือกไฟล์ตารางเรียน');
    if (
      !file.size ||
      file.size > 10 * 1024 * 1024 ||
      file.size !== file.buffer.length
    )
      throw new AppError(413, 'DOCUMENT_SIZE', 'ไฟล์ต้องมีขนาดไม่เกิน 10 MB');
    if (
      !(file.mimetype === 'application/pdf'
        ? file.buffer.subarray(0, 5).toString() === '%PDF-'
        : looksLike(file.mimetype, file.buffer))
    )
      throw new AppError(
        400,
        'DOCUMENT_TYPE',
        'รองรับ PDF, JPG และ PNG เท่านั้น',
      );
    const ocr = await this.ocr.readTimetableDocument(file.buffer, file.mimetype);
    const draft = extractTimetable(ocr.lines);
    return draft;
  }

  private requireTeacher(user: AppUser) {
    if (user.role !== 'teacher') throw new AppError(403, 'FORBIDDEN', 'เฉพาะบัญชีอาจารย์');
  }

  async teachingRows(user: AppUser) {
    this.requireTeacher(user);
    const rows = await this.repo.teachingRows(user.id);
    return rows.map(row => ({ ...row, teacherName: user.fullName ?? '' }));
  }

  async resetTeaching(user: AppUser) {
    this.requireTeacher(user);
    const owned = await this.courses.listFor(user);
    const removed = await this.repo.clearSchedules(owned.map(course => course.id));
    for (const id of new Set(removed)) await this.schedules.sync(id);
    return { removed: removed.length };
  }

  async previewTeaching(user: AppUser, file?: TimetableFile) {
    this.requireTeacher(user);
    const { rows, warnings } = await this.readDocument(file);
    return { rows, warnings };
  }

  async importTeaching(user: AppUser, body: unknown) {
    this.requireTeacher(user);
    const { rows } = parseBody(importSchema, body);
    const owned = await this.courses.listFor(user);
    const groups = new Map<string, number[]>();
    const results: { index: number; status: string; message: string; courseId?: string }[] = [];
    for (const [index, row] of rows.entries()) {
      const key = JSON.stringify([normalizeCode(row.courseCode), normalizeSection(row.section)]);
      const indices = groups.get(key) ?? [];
      indices.push(index);
      groups.set(key, indices);
    }

    for (const indices of groups.values()) {
      const group = indices.map(index => rows[index]);
      const { courseCode: code, section, courseName: name } = group[0];
      let courseId: string | undefined;
      try {
        if (!code || !section) throw new AppError(400, 'MISSING_KEY', 'กรุณากรอกรหัสวิชาและกลุ่มเรียน');
        const matches = owned.filter(item => normalizeCode(item.code) === normalizeCode(code)
          && normalizeSection(item.section ?? '') === normalizeSection(section));
        if (matches.length > 1) throw new AppError(409, 'DUPLICATE_COURSE', 'พบหลายวิชาที่มีรหัสและกลุ่มเดียวกัน กรุณาเลือกวิชาโดยตรง');
        if (!matches.length && group.some(row => row.courseName !== name))
          throw new AppError(400, 'NAME_CONFLICT', 'กรุณาใช้ชื่อเดียวกันทุกคาบของวิชานี้');
        const course = matches[0] ?? await this.courses.create(user, { code, name, section });
        courseId = course.id;
        const prefix = matches.length ? 'ใช้วิชาเดิม' : 'สร้างวิชาแล้ว';
        const { results: slots } = await this.importCourse(user, course.id, { rows: group });
        for (const slot of slots) {
          results.push({ ...slot, index: indices[slot.index], courseId, message: prefix + ' · ' + slot.message });
        }
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        const message = courseId ? 'มีรายวิชาแล้ว · ' + error.message : error.message;
        for (const index of indices) results.push({ index, status: 'failed', courseId, message });
      }
    }
    return { results: results.sort((a, b) => a.index - b.index) };
  }

  async preview(user: AppUser, file?: TimetableFile, courseId?: string) {
    if (courseId) {
      this.staff(user);
      await this.courses.getOwned(user, courseId);
    } else this.student(user);
    const draft = await this.readDocument(file);
    await writeOcrTextLog(
      courseId && draft.identity ? { ...user, ...draft.identity } : user,
      'ตารางเรียน',
      draft.ocrText,
    );
    if (!courseId) checkTimetableIdentity(user, draft.identity);
    const matches = courseId ? [] : await this.matches(user, { rows: draft.rows }, true);
    const savedAt = new Date();
    const expiresAt = timetableExpiry(savedAt);
    const ownershipProof = !courseId && draft.identity
      ? signTimetableIdentity(user.id, draft.identity, expiresAt, this.config.supabaseServiceRoleKey, documentCourses(draft.rows))
      : null;
    let savedTimetable = null;
    let saveError: string | null = null;
    if (!courseId && draft.identity && ownershipProof && draft.rows.length) {
      try {
        const { rows } = parseBody(importSchema, { rows: draft.rows });
        savedTimetable = await this.repo.save(user.id, {
          rows, identity: draft.identity, ownershipProof,
          savedAt: savedAt.toISOString(), expiresAt,
        });
      } catch {
        saveError = 'อ่านตารางแล้ว แต่บันทึกอัตโนมัติไม่สำเร็จ กรุณากดบันทึกอีกครั้ง';
      }
    }
    return { ...draft, ownershipProof, matches, savedTimetable, saveError };
  }

  async matches(user: AppUser, body: unknown, allowEmpty = false) {
    this.student(user);
    if (allowEmpty && (body as { rows: unknown[] }).rows.length === 0)
      return [];
    const { rows } = parseBody(matchSchema, body);
    const candidates = await this.repo.candidates(
      rows.map((row) => row.courseCode),
    );
    return rows.map((row) => matchTimetableRow(row, candidates));
  }
  async enroll(user: AppUser, body: unknown) {
    const studentCode = this.student(user);
    const { ownershipProof } = parseBody(saveTimetableSchema.pick({ ownershipProof: true }), body);
    const { courses } = readTimetableProof(user, ownershipProof, this.config.supabaseServiceRoleKey);
    const matches = await this.matches(user, body);
    const completed = new Set<string>();
    const results: {
      index: number;
      status: string;
      message: string;
      courseId?: string;
    }[] = [];
    for (const [index, match] of matches.entries()) {
      if (!match.course) {
        results.push({ index, status: match.status, message: match.message });
        continue;
      }
      if (!inDocument(courses, match.course.code, match.course.section)) {
        results.push({
          index,
          status: 'failed',
          message: 'วิชานี้ไม่อยู่ในตารางเรียนที่อัปโหลด กรุณาอัปโหลดตารางเรียนใหม่',
        });
        continue;
      }
      const courseId = match.course.id;
      try {
        const exists =
          completed.has(courseId) ||
          (await this.roster.listCodes(courseId)).includes(studentCode);
        if (!exists) await this.roster.addCodes(courseId, [studentCode]);
        completed.add(courseId);
        results.push({
          index,
          courseId,
          status: exists ? 'existing' : 'enrolled',
          message: exists
            ? 'มีชื่อในรายวิชานี้แล้ว'
            : 'เพิ่มชื่อเข้ารายวิชาแล้ว',
        });
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        results.push({ index, status: 'failed', message: error.message });
      }
    }
    return { results };
  }
  async importCourse(user: AppUser, courseId: string, body: unknown) {
    this.staff(user);
    const course = await this.courses.getOwned(user, courseId);
    const { rows } = parseBody(importSchema, body);
    const rooms = await this.rooms.list();
    const existing = await this.schedules.list(user, courseId);
    const results: { index: number; status: string; message: string }[] = [];
    for (const [index, row] of rows.entries()) {
      try {
        if (
          normalizeCode(row.courseCode) !== normalizeCode(course.code) ||
          (row.section &&
            normalizeSection(row.section) !==
              normalizeSection(course.section ?? ''))
        )
          throw new AppError(
            400,
            'COURSE_MISMATCH',
            'รหัสวิชาหรือกลุ่มไม่ตรงกับวิชานี้',
          );
        if (
          row.weekday === null ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.startTime) ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.endTime)
        )
          throw new AppError(400, 'INVALID_TIME', 'กรุณาระบุวันและเวลาให้ครบ');
        checkTimes(row.startTime, row.endTime);
        const hits = rooms.filter(
          (room) => normalizeCode(room.name) === normalizeCode(row.roomName),
        );
        if (hits.length !== 1)
          throw new AppError(
            400,
            'ROOM_NOT_FOUND',
            'กรุณาเลือกห้องที่มีในระบบ',
          );
        const roomId = hits[0].id;
        if (
          existing.some(
            (s) =>
              s.weekday === row.weekday &&
              s.startTime === row.startTime &&
              s.endTime === row.endTime &&
              s.roomId === roomId,
          )
        ) {
          results.push({
            index,
            status: 'existing',
            message: 'มีตารางนี้แล้ว',
          });
          continue;
        }
        const saved = await this.schedules.create(user, courseId, {
          weekday: row.weekday,
          startTime: row.startTime,
          endTime: row.endTime,
          roomId,
        });
        existing.push(saved);
        results.push({ index, status: 'imported', message: 'บันทึกตารางแล้ว' });
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        results.push({ index, status: 'failed', message: error.message });
      }
    }
    return { results };
  }
}
